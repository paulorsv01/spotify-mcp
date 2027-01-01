import { env } from "cloudflare:workers";
import { normalizeUri, SpotifyError, type SpotifyClient } from "./spotify";

type Playlist = { id: string; public: boolean | null; collaborative: boolean; owner: { id: string } };

export function sessionTracks(uris: string[]) {
  return uris.map((input) => {
    const { type, uri } = normalizeUri(input);
    if (type !== "track") throw new SpotifyError("Listening sessions accept only tracks.", 400);
    return uri;
  });
}

// Only the create response can establish identity. Names and playback context
// can both point at unrelated playlists.
export async function sessionPlaylist(client: SpotifyClient, action: { start: true } | { current: string | undefined }) {
  const key = `session-playlist:${client.userId}`;
  const id = await env.OAUTH_KV.get(key);
  if ("current" in action && (!id || action.current !== `spotify:playlist:${id}`)) {
    throw new SpotifyError("Playback is outside the listening session. Nothing added. Use start_session only for a new session.", 400);
  }
  const playlist = id
    ? await client.request<Playlist>("GET", `/playlists/${encodeURIComponent(id)}`, {
        query: { fields: "id,public,collaborative,owner(id)" },
      })
    : await client.request<Playlist>("POST", "/me/playlists", {
        body: { name: "Spotify MCP Session", public: false, description: "Starting a new Spotify MCP session replaces these tracks." },
      });
  if (!playlist || !/^[A-Za-z0-9]{22}$/.test(playlist.id) || (id && id !== playlist.id) ||
      playlist.owner?.id !== client.userId || playlist.public !== false || playlist.collaborative !== false) {
    throw new SpotifyError("Cannot verify a private, non-collaborative session playlist owned by this account. No tracks changed.", 403);
  }
  if (!id) await env.OAUTH_KV.put(key, playlist.id);
  return { uri: `spotify:playlist:${playlist.id}`, items: `/playlists/${playlist.id}/items` };
}
