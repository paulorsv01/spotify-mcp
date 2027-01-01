import { env } from "cloudflare:workers";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { ICON } from "./icon";
import { COVERS, OLD_PLAYER_URIS, PLAYER_URI, type Playing, playerHtml } from "./player";
import { sessionPlaylist, sessionTracks } from "./session";
import { type Fetcher, normalizeUri, SpotifyClient, SpotifyError, type SpotifyProps } from "./spotify";

export const VERSION = "0.1.0";

// Every tool states all three hints, so clients can decide which calls need
// approval. Starting a session replaces the previous session playlist.
export const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
export const CONTROL = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
const failure = (error: string) => ({ ...text(error), isError: true });
const json = (value: unknown) => text(JSON.stringify(value, null, 2));

type Item = {
  name?: string;
  uri?: string;
  duration_ms?: number;
  artists?: { name: string }[];
  album?: { name?: string; images?: Image[] };
  show?: { name?: string };
  images?: Image[];
  external_urls?: { spotify?: string };
  /** The item asked for, when Spotify plays the version of another market. */
  linked_from?: { uri?: string };
};

type Image = { url: string; width: number | null };

type Device = { id: string | null; name: string; type: string; is_active: boolean; is_restricted: boolean; volume_percent: number | null; supports_volume?: boolean };

const formatItem = (item: Item | null | undefined) =>
  item
    ? {
        name: item.name,
        uri: item.uri,
        ...(item.artists ? { artists: item.artists.map((a) => a.name) } : {}),
        ...(item.album?.name ? { album: item.album.name } : {}),
        ...(item.show?.name ? { show: item.show.name } : {}),
        duration_ms: item.duration_ms,
      }
    : null;

const formatDevice = (d: Device) => ({
  id: d.id,
  name: d.name,
  type: d.type,
  active: d.is_active,
  volume_percent: d.volume_percent,
  ...(d.is_restricted ? { restricted: true } : {}),
  ...(d.supports_volume === false ? { supports_volume: false } : {}),
});

type Player = {
  is_playing: boolean;
  progress_ms: number | null;
  shuffle_state: boolean;
  repeat_state: string;
  currently_playing_type: string;
  device: Device;
  item: Item | null;
  context: { type: string; uri: string } | null;
  actions?: { disallows?: Partial<Record<string, boolean>> };
};

/** The smallest cover that is sharp at the card's size. */
function coverOf(item: Item): string | null {
  const images = [...(item.album?.images ?? item.images ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (images.find(({ width }) => (width ?? 0) >= 300) ?? images.at(-1))?.url ?? null;
}

function playingOf({ item, device, is_playing, progress_ms, currently_playing_type, actions }: Player): Playing {
  const no = actions?.disallows ?? {};
  const free = !device.is_restricted;
  return {
    title: item?.name ?? (currently_playing_type === "ad" ? "Advertisement" : "Unknown"),
    by: item?.artists?.map(({ name }) => name).join(", ") ?? item?.show?.name ?? "Spotify",
    from: item?.album?.name ?? null,
    link: item?.external_urls?.spotify ?? null,
    cover: item && coverOf(item),
    is_playing,
    progress_ms: progress_ms ?? 0,
    duration_ms: item?.duration_ms ?? 0,
    device: { name: device.name, volume_percent: device.volume_percent },
    can: {
      toggle: free && !(is_playing ? no.pausing : no.resuming),
      next: free && !no.skipping_next,
      previous: free && !no.skipping_prev,
      seek: free && !no.seeking && !!item?.duration_ms,
      volume: free && device.supports_volume !== false && device.volume_percent !== null,
    },
  };
}

const playback = (client: SpotifyClient) => client.request<Player>("GET", "/me/player", { query: { additional_types: "track,episode" } });

// Some clients give the assistant only the structured content, so it says all
// that the text does. The card reads `playing`.
function report(state: Player) {
  const summary = {
    is_playing: state.is_playing,
    item: formatItem(state.item),
    type: state.currently_playing_type,
    progress_ms: state.progress_ms,
    context: state.context ? { type: state.context.type, uri: state.context.uri } : null,
    device: formatDevice(state.device),
    shuffle: state.shuffle_state,
    repeat: state.repeat_state,
  };
  return { ...json(summary), structuredContent: { ...summary, at: Date.now(), playing: playingOf(state) } };
}

const nothing = (message: string, starting = false) => ({ ...text(message), structuredContent: { message, starting, at: Date.now(), playing: null } });

/**
 * What plays after a play command, once Spotify reports it. A device that was
 * idle takes some seconds; until then Spotify reports nothing, or the item from before.
 */
async function started(client: SpotifyClient, uris: string[], deviceId?: string): Promise<Player | null> {
  for (const pause of [300, 500, 700, 1000, 1500, 2000]) {
    await new Promise((done) => setTimeout(done, pause));
    // Spotify took the command already, so a failure to read is not a failure to play.
    const state = await playback(client).catch(() => null);
    if (!state?.is_playing || (deviceId && state.device.id !== deviceId)) continue;
    if (!uris.length || [state.item?.uri, state.item?.linked_from?.uri, state.context?.uri].some((uri) => uri && uris.includes(uri))) return state;
  }
  return null;
}

/** Resolves the Spotify client for the current MCP request. Tests pass their own. */
export type ClientFactory = () => SpotifyClient;

export function defaultClient(fetcher: Fetcher = fetch): ClientFactory {
  return () => {
    const props = getMcpAuthContext()?.props as SpotifyProps | undefined;
    if (!props?.accessToken) throw new SpotifyError("Not connected to Spotify: reconnect the connector.", 401);
    return new SpotifyClient(props, { clientId: env.SPOTIFY_CLIENT_ID, clientSecret: env.SPOTIFY_CLIENT_SECRET }, fetcher);
  };
}

const deviceId = z.string().min(1).max(100).optional().describe("Target device id from list_devices; defaults to the active device");

export function createServer(clientFactory: ClientFactory = defaultClient()): McpServer {
  const server = new McpServer(
    { name: "spotify", title: "Spotify", version: VERSION, icons: [ICON] },
    {
      instructions:
        "Controls the owner's Spotify playback (Premium required). Call get_playback to see what is playing and on which device. " +
        "play brings a player card, which then keeps itself up to date: call show_player only when the owner asks to see or control the player. " +
        "If a command fails with no active device, call list_devices and pass a device_id, or use transfer_playback. " +
        "To play something by name, call search first and pass the result's uri to play.",
    },
  );

  // Wraps a handler so Spotify errors come back as tool errors the model can read.
  const run =
    <A>(handler: (client: SpotifyClient, args: A) => Promise<ReturnType<typeof text> & { structuredContent?: Record<string, unknown> }>) =>
    async (args: A) => {
      try {
        return await handler(clientFactory(), args);
      } catch (error) {
        if (error instanceof SpotifyError) return failure(error.message);
        throw error;
      }
    };

  const now = run(async (client) => {
    const state = await playback(client);
    return state ? report(state) : nothing("Nothing is playing and no device is active.");
  });

  // The card reads this one too.
  server.registerTool(
    "get_playback",
    {
      title: "What is playing",
      description: "What is playing now: track or episode, progress, device, volume, shuffle, repeat and the playing context (album or playlist).",
      annotations: READ,
    },
    now,
  );

  // Where a client shows cards, each call of these two brings the player.
  const withPlayer = { ui: { resourceUri: PLAYER_URI } };

  registerAppTool(
    server,
    "show_player",
    {
      title: "Player",
      description:
        "Shows the owner a player card with controls. Only when the owner asks to see or control the player, " +
        "never after play, which brings it. To know what is playing, call get_playback.",
      annotations: READ,
      // The entry point lets the owner open the player without asking in a chat.
      _meta: { ...withPlayer, "openai/ui": { entrypoints: [{ type: "global" }] } },
    },
    now,
  );

  registerAppTool(
    server,
    "play",
    {
      title: "Play",
      description:
        "Resumes playback, or starts something new. uri: one spotify:<type>:<id> or open.spotify.com link; a track or episode plays alone, " +
        "an album, playlist, artist or show plays as a context. uris: several tracks or episodes to play in order. Use start_session instead for a list you can extend later. " +
        "offset: position in the album or playlist to start at (0-based). position_ms: where to start in the first item. " +
        "Answers with what is playing, and brings the player card, so there is no need to call get_playback or show_player after it.",
      inputSchema: z.object({
        uri: z.string().max(300).optional(),
        uris: z.array(z.string().max(300)).min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
        position_ms: z.number().int().min(0).optional(),
        device_id: deviceId,
      }),
      annotations: CONTROL,
      _meta: withPlayer,
    },
    run(async (client, { uri, uris, offset, position_ms, device_id }) => {
      if (uri && uris) return failure("Pass either uri or uris, not both.");
      let body: Record<string, unknown> | undefined;
      let targets: string[] = [];
      if (uris) {
        const list = uris.map((u) => normalizeUri(u));
        const bad = list.find((u) => u.type !== "track" && u.type !== "episode");
        if (bad) return failure(`uris takes only tracks and episodes; ${bad.uri} is a ${bad.type}. Pass it as uri instead.`);
        targets = list.map((u) => u.uri);
        body = { uris: targets };
      } else if (uri) {
        const target = normalizeUri(uri);
        body = target.type === "track" || target.type === "episode" ? { uris: [target.uri] } : { context_uri: target.uri };
        targets = [target.uri];
      }
      if (offset !== undefined) {
        if (!body?.context_uri) return failure("offset works only with an album, playlist or show uri.");
        body.offset = { position: offset };
      }
      if (position_ms !== undefined) body = { ...body, position_ms };
      await client.request("PUT", "/me/player/play", { query: { device_id }, body });
      const state = await started(client, targets, device_id);
      return state ? report(state) : nothing("Spotify accepted it, but the device has not started yet. It can take some seconds more.", true);
    }),
  );

  server.registerTool(
    "pause",
    { title: "Pause", description: "Pauses playback.", inputSchema: z.object({ device_id: deviceId }), annotations: CONTROL },
    run(async (client, { device_id }) => {
      await client.request("PUT", "/me/player/pause", { query: { device_id } });
      return text("Paused.");
    }),
  );

  server.registerTool(
    "next_track",
    { title: "Next track", description: "Skips to the next item in the queue.", inputSchema: z.object({ device_id: deviceId }), annotations: CONTROL },
    run(async (client, { device_id }) => {
      await client.request("POST", "/me/player/next", { query: { device_id } });
      return text("Skipped to the next item.");
    }),
  );

  server.registerTool(
    "previous_track",
    {
      title: "Previous track",
      description: "Goes back to the previous item. Spotify restarts the current item instead when it has played for a few seconds.",
      inputSchema: z.object({ device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { device_id }) => {
      await client.request("POST", "/me/player/previous", { query: { device_id } });
      return text("Went back.");
    }),
  );

  server.registerTool(
    "seek",
    {
      title: "Seek",
      description: "Jumps to a position in the current item, in milliseconds (90 s = 90000). Past the end skips to the next item.",
      inputSchema: z.object({ position_ms: z.number().int().min(0), device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { position_ms, device_id }) => {
      await client.request("PUT", "/me/player/seek", { query: { position_ms, device_id } });
      return text(`Moved to ${Math.floor(position_ms / 60000)}:${String(Math.floor((position_ms % 60000) / 1000)).padStart(2, "0")}.`);
    }),
  );

  server.registerTool(
    "set_volume",
    {
      title: "Set volume",
      description: "Sets the device volume from 0 to 100. Some devices (most phones) do not accept remote volume.",
      inputSchema: z.object({ volume_percent: z.number().int().min(0).max(100), device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { volume_percent, device_id }) => {
      await client.request("PUT", "/me/player/volume", { query: { volume_percent, device_id } });
      return text(`Volume set to ${volume_percent}%.`);
    }),
  );

  server.registerTool(
    "set_shuffle",
    {
      title: "Set shuffle",
      description: "Turns shuffle on or off.",
      inputSchema: z.object({ state: z.boolean(), device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { state, device_id }) => {
      await client.request("PUT", "/me/player/shuffle", { query: { state, device_id } });
      return text(`Shuffle ${state ? "on" : "off"}.`);
    }),
  );

  server.registerTool(
    "set_repeat",
    {
      title: "Set repeat",
      description: "Sets repeat: track repeats the current item, context repeats the album or playlist, off turns it off.",
      inputSchema: z.object({ state: z.enum(["track", "context", "off"]), device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { state, device_id }) => {
      await client.request("PUT", "/me/player/repeat", { query: { state, device_id } });
      return text(`Repeat set to ${state}.`);
    }),
  );

  server.registerTool(
    "list_devices",
    {
      title: "List devices",
      description: "Spotify devices available now (phones, computers, speakers, TVs), with id, type, volume and which one is active.",
      annotations: READ,
    },
    run(async (client) => {
      const data = await client.request<{ devices: Device[] }>("GET", "/me/player/devices");
      const devices = (data?.devices ?? []).map(formatDevice);
      if (!devices.length) return text("No devices available. Open Spotify on a device signed in to this account.");
      return json(devices);
    }),
  );

  server.registerTool(
    "transfer_playback",
    {
      title: "Transfer playback",
      description: "Moves playback to another device from list_devices. play: true starts playing there; false keeps the current play or pause state.",
      inputSchema: z.object({ device_id: z.string().min(1).max(100), play: z.boolean().default(true) }),
      annotations: CONTROL,
    },
    run(async (client, { device_id, play }) => {
      await client.request("PUT", "/me/player", { body: { device_ids: [device_id], play } });
      return text(`Playback moved to device ${device_id}.`);
    }),
  );

  const batch = z.array(z.string().max(300)).min(1).max(100);

  server.registerTool(
    "add_to_queue",
    {
      title: "Queue next",
      description: "Queues tracks or episodes after existing manual requests, before the rest of the playing list. Pass uri or uris (Spotify URIs or links). To extend a session at the end, use append_to_session.",
      inputSchema: z.object({ uri: z.string().max(300).optional(), uris: batch.optional(), device_id: deviceId }),
      annotations: CONTROL,
    },
    run(async (client, { uri, uris, device_id }) => {
      if ((uri === undefined) === (uris === undefined)) return failure("Pass either uri or uris.");
      const targets = (uris ?? [uri!]).map(normalizeUri);
      const bad = targets.find(({ type }) => type !== "track" && type !== "episode");
      if (bad) return failure(`Only tracks and episodes can be queued; ${bad.uri} is a ${bad.type}.`);
      let added = 0;
      for (const target of targets) {
        try {
          await client.request("POST", "/me/player/queue", { query: { uri: target.uri, device_id } });
          added++;
        } catch (error) {
          if (!added || !(error instanceof SpotifyError)) throw error;
          return failure(`Queued the first ${added} items. Do not retry those. ${error.message}`);
        }
      }
      return text(uri ? `Added ${targets[0]!.uri} to the queue.` : `Queued ${added} items.`);
    }),
  );

  server.registerTool(
    "start_session",
    {
      title: "Start a listening session",
      description: "Replaces the connector's private session playlist with 1–100 tracks (Spotify URIs or links) and starts playback. Only for a new session. To keep the current song playing, use append_to_session.",
      inputSchema: z.object({ uris: batch, device_id: deviceId }),
      annotations: { ...CONTROL, destructiveHint: true },
    },
    run(async (client, { uris, device_id }) => {
      const tracks = sessionTracks(uris);
      const session = await sessionPlaylist(client, { start: true });
      await client.request("PUT", session.items, { body: { uris: tracks } });
      await client.request("PUT", "/me/player/play", { query: { device_id }, body: { context_uri: session.uri } });
      return text(`Requested playback of ${tracks.length} tracks in ${session.uri}.`);
    }),
  );

  server.registerTool(
    "append_to_session",
    {
      title: "Append to the end of the listening session",
      description: "Adds 1–100 tracks (Spotify URIs or links) to the end of the active session playlist without restarting playback. Requires start_session. Never start a new session automatically if this fails.",
      inputSchema: z.object({ uris: batch }),
      annotations: CONTROL,
    },
    run(async (client, { uris }) => {
      const tracks = sessionTracks(uris);
      const state = await playback(client);
      const session = await sessionPlaylist(client, { current: state?.context?.uri });
      await client.request("POST", session.items, { body: { uris: tracks } });
      return text(`Appended ${tracks.length} tracks to the session playlist.${state?.shuffle_state ? " Shuffle is on, so playback order may differ." : ""}`);
    }),
  );

  const limitSchema = z.number().int().min(1).max(50).default(10);

  server.registerTool(
    "get_queue",
    {
      title: "Get queue",
      description: "The item playing now and the next items in the queue.",
      inputSchema: z.object({ limit: limitSchema }),
      annotations: READ,
    },
    run(async (client, { limit }) => {
      const data = await client.request<{ currently_playing: Item | null; queue: Item[] }>("GET", "/me/player/queue");
      return json({ currently_playing: formatItem(data?.currently_playing), queue: (data?.queue ?? []).slice(0, limit).map(formatItem) });
    }),
  );

  server.registerTool(
    "get_top_items",
    {
      title: "Top artists or tracks",
      description: "Spotify's ranking of the owner's top artists or tracks, without play counts.",
      inputSchema: z.object({
        type: z.enum(["artists", "tracks"]),
        time_range: z.enum(["short_term", "medium_term", "long_term"]).default("medium_term")
          .describe("short_term: last 4 weeks, medium_term: last 6 months, long_term: about a year"),
        limit: limitSchema,
      }),
      annotations: READ,
    },
    run(async (client, { type, time_range, limit }) => {
      const data = await client.request<{ items: Item[] }>("GET", `/me/top/${type}`, { query: { time_range, limit } });
      return json({ [type]: (data?.items ?? []).map(formatItem) });
    }),
  );

  server.registerTool(
    "get_recently_played",
    {
      title: "Recently played tracks",
      description: "Tracks played most recently, newest first, with timestamps and playlist or album context when available.",
      inputSchema: z.object({ limit: limitSchema }),
      annotations: READ,
    },
    run(async (client, { limit }) => {
      type Play = { track: Item; played_at: string; context?: Player["context"] };
      const data = await client.request<{ items: Play[] }>("GET", "/me/player/recently-played", { query: { limit } });
      return json({
        items: (data?.items ?? []).map(({ track, played_at, context }) => ({
          track: formatItem(track),
          played_at,
          ...(context ? { context: { type: context.type, uri: context.uri } } : {}),
        })),
      });
    }),
  );

  server.registerTool(
    "search",
    {
      title: "Search",
      description:
        "Searches the Spotify catalog and returns names and URIs to pass to play or add_to_queue. " +
        "Supports field filters in query, such as artist:, album:, track:, year:. Development Mode apps return at most 10 results per type.",
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        types: z.array(z.enum(["track", "album", "artist", "playlist", "show", "episode"])).min(1).default(["track"]),
        limit: z.number().int().min(1).max(10).default(5),
        market: z.string().regex(/^[A-Z]{2}$/).optional().describe("ISO 3166-1 alpha-2 country code; defaults to the account's country"),
      }),
      annotations: READ,
    },
    run(async (client, { query, types, limit, market }) => {
      type Page = { items: (Item & { owner?: { display_name?: string }; publisher?: string; release_date?: string } | null)[] };
      const data = await client.request<Record<string, Page>>("GET", "/search", {
        query: { q: query, type: [...new Set(types)].join(","), limit, market },
      });
      const result: Record<string, unknown[]> = {};
      for (const type of types) {
        const page = data?.[`${type}s`];
        result[`${type}s`] = (page?.items ?? [])
          .filter((item): item is NonNullable<typeof item> => item !== null)
          .map((item) => ({
            ...formatItem(item),
            ...(item.owner?.display_name ? { owner: item.owner.display_name } : {}),
            ...(item.publisher ? { publisher: item.publisher } : {}),
            ...(item.release_date ? { release_date: item.release_date } : {}),
          }));
      }
      return json(result);
    }),
  );

  const origin = new URL(env.MCP_RESOURCE).origin;
  const _meta = { ui: { csp: { resourceDomains: [origin, COVERS] }, prefersBorder: false } };
  for (const uri of [PLAYER_URI, ...OLD_PLAYER_URIS]) {
    registerAppResource(server, "Player", uri, { description: "What is playing, with its controls.", _meta }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: playerHtml(origin), _meta }],
    }));
  }

  return server;
}
