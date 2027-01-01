import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/mcp";
import { OLD_PLAYER_URIS, type Playing } from "../src/player";
import { normalizeUri, SpotifyClient, type SpotifyProps } from "../src/spotify";
import { fakeSpotify } from "./fake-spotify";

const creds = { clientId: "test-client-id", clientSecret: "test-client-secret" };
const props = (over: Partial<SpotifyProps> = {}): SpotifyProps => ({
  userId: "test-user",
  displayName: "Test User",
  accessToken: "access-1",
  refreshToken: "refresh-1",
  expiresAt: Date.now() + 3_600_000,
  ...over,
});

async function connect(spotify = fakeSpotify(), p = props()) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(() => new SpotifyClient(p, creds, spotify.fetcher)).connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean; structuredContent?: { playing: Playing | null; [key: string]: unknown } };
    return { text: result.content[0]!.text, isError: result.isError ?? false, playing: result.structuredContent?.playing, structured: result.structuredContent };
  };
  return { client, call, spotify };
}

describe("tools", () => {
  it("cover the playback surface and state all three hints", async () => {
    const { tools } = await (await connect()).client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "add_to_queue", "append_to_session", "get_playback", "get_queue", "get_recently_played", "get_top_items", "list_devices", "next_track", "pause", "play",
      "previous_track", "search", "seek", "set_repeat", "set_shuffle", "set_volume", "show_player", "start_session", "transfer_playback",
    ]);
    for (const tool of tools) {
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean");
      expect(tool.annotations?.destructiveHint, tool.name).toBe(tool.name === "start_session");
      expect(typeof tool.annotations?.openWorldHint, tool.name).toBe("boolean");
    }
    const reads = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort();
    expect(reads).toEqual(["get_playback", "get_queue", "get_recently_played", "get_top_items", "list_devices", "search", "show_player"]);
  });
});

describe("listening history", () => {
  it("asks for the selected ranking and defaults to six months", async () => {
    const { call, spotify } = await connect();
    const artists = await call("get_top_items", { type: "artists" });
    expect(JSON.parse(artists.text).artists).toEqual([{ name: "Band", uri: "spotify:artist:band" }]);
    expect(Object.fromEntries(spotify.calls[0]!.url.searchParams)).toEqual({ time_range: "medium_term", limit: "10" });
    for (const time_range of ["short_term", "long_term"]) {
      const tracks = await call("get_top_items", { type: "tracks", time_range, limit: 50 });
      expect(JSON.parse(tracks.text).tracks).toMatchObject([{ name: "Song", artists: ["Band"] }]);
      expect(Object.fromEntries(spotify.calls.at(-1)!.url.searchParams)).toEqual({ time_range, limit: "50" });
    }
  });

  it("keeps repeated plays with their times and optional context", async () => {
    const { call, spotify } = await connect();
    const recent = await call("get_recently_played", { limit: 50 });
    expect(spotify.calls[0]!.url.searchParams.get("limit")).toBe("50");
    const track = { name: "Song", artists: ["Band"] };
    expect(JSON.parse(recent.text).items).toEqual([
      { track, played_at: "2026-12-01T12:00:00Z", context: { type: "playlist", uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M" } },
      { track, played_at: "2026-12-01T11:00:00Z" },
    ]);
  });

  it("rejects invalid limits before calling Spotify", async () => {
    const { call, spotify } = await connect();
    expect((await call("get_recently_played", { limit: 51 })).isError).toBe(true);
    expect((await call("get_top_items", { type: "artists", limit: 0 })).isError).toBe(true);
    expect(spotify.calls).toHaveLength(0);
  });

  it("asks older connections to reauthorize only for history", async () => {
    const { call } = await connect(fakeSpotify({ denyHistory: true }));
    for (const result of [await call("get_top_items", { type: "tracks" }), await call("get_recently_played")]) {
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(/reauthorize the connector/i);
    }
    expect((await call("get_playback")).isError).toBe(false);
  });
});

describe("listening sessions", () => {
  const first = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
  const last = "spotify:track:0VjIjW4GlUZAMYd2vXMi3b";

  it("appends beyond the queue preview without restarting or touching the manual queue", async () => {
    const { call, spotify } = await connect();
    const uris = Array(29).fill(first);
    expect((await call("start_session", { uris, device_id: "dev-1" })).isError).toBe(false);
    expect(spotify.calls[0]!.body).toMatchObject({ public: false });
    const play = spotify.calls.find(c => c.url.pathname.endsWith("/play"))!;
    expect(play.body).toEqual({ context_uri: `spotify:playlist:${spotify.session.id}` });
    expect(play.url.searchParams.get("device_id")).toBe("dev-1");
    const next = await connect(spotify);
    spotify.calls.length = 0;
    expect((await next.call("append_to_session", { uris: [last, first] })).isError).toBe(false);
    expect(spotify.items).toEqual([...uris, last, first]);
    expect(spotify.calls.filter(c => c.method !== "GET").map(c => [c.method, c.url.pathname, c.body])).toEqual([
      ["POST", `/v1/playlists/${spotify.session.id}/items`, { uris: [last, first] }],
    ]);
    expect(spotify.calls.some(c => c.url.pathname.endsWith("/queue"))).toBe(false);
    expect((await next.call("start_session", { uris: [last] })).isError).toBe(false);
    expect(spotify.items).toEqual([last]);
    expect(spotify.calls.some(c => c.url.pathname === "/v1/me/playlists")).toBe(false);
  });

  it("refuses a different context and a session that became public", async () => {
    const { call, spotify } = await connect();
    const uris = [first];
    await call("start_session", { uris });
    spotify.session.public = true;
    expect((await call("append_to_session", { uris })).isError).toBe(true);
    await call("play", { uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M" });
    spotify.session.public = false;
    spotify.calls.length = 0;
    expect((await call("append_to_session", { uris })).text).toMatch(/start_session/);
    expect(spotify.calls.every(c => c.method === "GET")).toBe(true);
    expect(spotify.items).toEqual(uris);
  });

  it("keeps ordinary play and manual batches available without playlist permissions", async () => {
    const { call, spotify } = await connect(fakeSpotify({ denyPlaylists: true }));
    const uris = [first, last];
    expect((await call("start_session", { uris })).text).toMatch(/reauthorize/i);
    expect((await call("play", { uris })).isError).toBe(false);
    expect((await call("add_to_queue", { uris })).isError).toBe(false);
    expect(spotify.calls.filter(c => c.url.pathname.endsWith("/queue")).map(c => c.url.searchParams.get("uri"))).toEqual(uris);
  });

  it("validates the whole batch before writing", async () => {
    const { call, spotify } = await connect();
    for (const name of ["add_to_queue", "start_session", "append_to_session"]) {
      expect((await call(name, { uris: [first, "spotify:album:1DFixLWuPkv3KT3TnV35m3"] })).isError).toBe(true);
    }
    expect(spotify.calls).toHaveLength(0);
  });
});

describe("playback", () => {
  it("calls fetch without binding it to the Spotify client, as required by Workers", async () => {
    const client = new SpotifyClient(props(), creds, async function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Response.json({ devices: [] });
    });
    expect(await client.request("GET", "/me/player/devices")).toEqual({ devices: [] });
  });

  it("summarizes the current state", async () => {
    const { call } = await connect();
    const out = JSON.parse((await call("get_playback")).text);
    expect(out).toMatchObject({ is_playing: true, item: { name: "Song", artists: ["Artist"] }, device: { id: "dev-1", active: true }, repeat: "off" });
  });

  it("plays a track link as uris and an album as context, with offset", async () => {
    const { call, spotify } = await connect();
    await call("play", { uri: "https://open.spotify.com/intl-pt/track/4uLU6hMCjMI75M1A2tKUQC?si=abc" });
    await call("play", { uri: "spotify:album:1DFixLWuPkv3KT3TnV35m3", offset: 2, device_id: "dev-1" });
    const [first, second] = spotify.playerCalls().filter(({ method }) => method === "PUT");
    expect(first!.body).toEqual({ uris: ["spotify:track:4uLU6hMCjMI75M1A2tKUQC"] });
    expect(second!.body).toEqual({ context_uri: "spotify:album:1DFixLWuPkv3KT3TnV35m3", offset: { position: 2 } });
    expect(second!.url.searchParams.get("device_id")).toBe("dev-1");
  });

  it("resumes with no body and refuses offset without a context", async () => {
    const { call, spotify } = await connect();
    expect((await call("play")).isError).toBe(false);
    expect(spotify.playerCalls()[0]!.body).toBeUndefined();
    expect((await call("play", { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", offset: 1 })).isError).toBe(true);
  });

  it("sends the simple commands to the right endpoints", async () => {
    const { call, spotify } = await connect();
    await call("pause");
    await call("next_track");
    await call("previous_track");
    await call("seek", { position_ms: 90000 });
    await call("set_volume", { volume_percent: 30 });
    await call("set_shuffle", { state: true });
    await call("set_repeat", { state: "context" });
    await call("transfer_playback", { device_id: "dev-2" });
    await call("add_to_queue", { uri: "spotify:track:0VjIjW4GlUZAMYd2vXMi3b" });
    const seen = spotify.playerCalls().map((c) => `${c.method} ${c.url.pathname}?${c.url.searchParams}`);
    expect(seen).toEqual([
      "PUT /v1/me/player/pause?",
      "POST /v1/me/player/next?",
      "POST /v1/me/player/previous?",
      "PUT /v1/me/player/seek?position_ms=90000",
      "PUT /v1/me/player/volume?volume_percent=30",
      "PUT /v1/me/player/shuffle?state=true",
      "PUT /v1/me/player/repeat?state=context",
      "PUT /v1/me/player?",
      "POST /v1/me/player/queue?uri=spotify%3Atrack%3A0VjIjW4GlUZAMYd2vXMi3b",
    ]);
    expect(spotify.playerCalls()[7]!.body).toEqual({ device_ids: ["dev-2"], play: true });
  });

  it("explains a missing device instead of failing silently", async () => {
    const { call } = await connect(fakeSpotify({ activeDevice: false }));
    const out = await call("pause");
    expect(out.isError).toBe(true);
    expect(out.text).toMatch(/No active Spotify device.*list_devices/);
    expect((await call("get_playback")).text).toMatch(/Nothing is playing/);
  });

  it("reports Spotify's refusals", async () => {
    const { call } = await connect();
    const out = await call("set_volume", { volume_percent: 10, device_id: "phone" });
    expect(out.isError).toBe(true);
    expect(out.text).toMatch(/refused/);
  });

  it("lists devices, queue and search results", async () => {
    const { call, spotify } = await connect();
    expect(JSON.parse((await call("list_devices")).text)[0]).toMatchObject({ id: "dev-1", name: "Laptop" });
    expect(JSON.parse((await call("get_queue")).text).queue).toHaveLength(1);
    const found = JSON.parse((await call("search", { query: "artist:Band", limit: 3 })).text);
    expect(found.tracks).toEqual([{ name: "Found", uri: "spotify:track:0VjIjW4GlUZAMYd2vXMi3b", artists: ["Band"], album: "LP", duration_ms: 1 }]);
    const search = spotify.playerCalls().at(-1)!.url;
    expect(Object.fromEntries(search.searchParams)).toEqual({ q: "artist:Band", type: "track", limit: "3" });
    await call("search", { query: "artist:Band", market: "BR" });
    expect(spotify.playerCalls().at(-1)!.url.searchParams.get("market")).toBe("BR");
  });
});

describe("the player card", () => {
  it("comes only when music starts or the owner asks for it, and may load covers", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const uriOf = (tool: (typeof tools)[number]) => (tool._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri;
    expect(tools.filter(uriOf).map(({ name }) => name).sort()).toEqual(["play", "show_player"]);
    const { contents } = await client.readResource({ uri: uriOf(tools.find(({ name }) => name === "play")!)! });
    expect(contents[0]).toMatchObject({ mimeType: "text/html;profile=mcp-app", _meta: { ui: { csp: { resourceDomains: expect.arrayContaining(["https://i.scdn.co"]) } } } });
  });

  it("still opens in old conversations", async () => {
    const { client } = await connect();
    for (const uri of OLD_PLAYER_URIS) {
      expect((await client.readResource({ uri })).contents[0]).toMatchObject({ uri, mimeType: "text/html;profile=mcp-app" });
    }
  });

  it("gets from show_player what get_playback tells", async () => {
    const { call } = await connect();
    expect(await call("show_player")).toMatchObject({ isError: false, playing: (await call("get_playback")).playing });
  });

  it("shows what plays right after play, even when an idle device takes a moment", async () => {
    const { call } = await connect(fakeSpotify({ slowStart: 2 }));
    const { playing, text } = await call("play", { uri: "spotify:album:1DFixLWuPkv3KT3TnV35m3" });
    expect(playing).toMatchObject({ title: "Song", is_playing: true });
    expect(JSON.parse(text)).toMatchObject({ context: { uri: "spotify:album:1DFixLWuPkv3KT3TnV35m3" } });
  });

  it("does not show the item from before, nor fail, when the new one is not reported in time", async () => {
    const { call } = await connect();
    expect(await call("play", { uri: "spotify:track:0VjIjW4GlUZAMYd2vXMi3b" })).toMatchObject({ isError: false, playing: null, structured: { starting: true } });
  });

  it("can be opened without a chat, under an icon that Claude accepts", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.find(({ name }) => name === "show_player")!._meta!["openai/ui"]).toEqual({ entrypoints: [{ type: "global" }] });
    const server = client.getServerVersion()!;
    expect(server.icons![0]!.src).toMatch(/^data:image\/png;base64,/);
    // Past about 16,000 characters Claude drops the whole description.
    expect(JSON.stringify(server).length).toBeLessThan(16_000);
  });

  it("gets a cover of the right size and what the device allows", async () => {
    const { playing } = await (await connect()).call("get_playback");
    expect(playing).toMatchObject({ title: "Song", by: "Artist", from: "Album", cover: "https://i.scdn.co/image/300", device: { name: "Laptop", volume_percent: 40 } });
    expect(playing!.can).toEqual({ toggle: true, next: true, previous: true, seek: true, volume: true });
  });

  it("tells an assistant that reads only the structured content all that the text says", async () => {
    const { text, structured } = await (await connect()).call("get_playback");
    expect(structured).toMatchObject(JSON.parse(text));
  });

  it("offers no control that Spotify would refuse", async () => {
    const ad = { item: null, currently_playing_type: "ad", actions: { disallows: { skipping_next: true, skipping_prev: true, pausing: true } } };
    const { playing } = await (await connect(fakeSpotify({ player: ad }))).call("get_playback");
    expect(playing).toMatchObject({ title: "Advertisement", cover: null, can: { toggle: false, next: false, previous: false, seek: false } });
    expect((await (await connect(fakeSpotify({ activeDevice: false }))).call("get_playback")).playing).toBeNull();
  });
});

describe("tokens", () => {
  it("refreshes an expired token before calling", async () => {
    const spotify = fakeSpotify();
    const { call } = await connect(spotify, props({ expiresAt: Date.now() - 1 }));
    await call("pause");
    expect(spotify.calls[0]!.url.href).toBe("https://accounts.spotify.com/api/token");
    expect(spotify.calls[1]!.auth).not.toBe("Bearer access-1");
  });

  it("retries once after a 401", async () => {
    const spotify = fakeSpotify({ expireFirstToken: true });
    const { call } = await connect(spotify);
    expect((await call("pause")).isError).toBe(false);
    expect(spotify.calls.map((c) => c.url.pathname)).toEqual(["/v1/me/player/pause", "/api/token", "/v1/me/player/pause"]);
  });

  it("tells the user to reconnect when the refresh token is revoked", async () => {
    const { call } = await connect(fakeSpotify(), props({ expiresAt: 0, refreshToken: "revoked" }));
    const out = await call("pause");
    expect(out.isError).toBe(true);
    expect(out.text).toMatch(/Refresh token revoked/);
  });
});

describe("normalizeUri", () => {
  it("accepts URIs and links, and rejects anything else", () => {
    expect(normalizeUri("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")).toEqual({ uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", type: "playlist" });
    expect(normalizeUri("https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk")).toEqual({ uri: "spotify:episode:4rOoJ6Egrf8K2IrywzwOMk", type: "episode" });
    expect(() => normalizeUri("https://evil.example/track/4uLU6hMCjMI75M1A2tKUQC")).toThrow();
    expect(() => normalizeUri("spotify:track:short")).toThrow();
  });
});
