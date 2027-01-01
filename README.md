# spotify-mcp

[![CI](https://github.com/paulorsv01/spotify-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/paulorsv01/spotify-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A self-hosted remote MCP server that controls Spotify playback through the [Spotify Web API](https://developer.spotify.com/documentation/web-api). Each person deploys their own copy on Cloudflare Workers Free with their own Spotify app, and adds it as a custom connector in Claude (claude.ai, desktop, mobile), ChatGPT, or a local MCP client such as Claude Code.

You ask in the chat ("play something by Nina Simone on the living room speaker", "skip this", "volume to 30", "what's next in the queue?") and the assistant calls the tools.

> [!NOTE]
> This is an unofficial, community project. It is not affiliated with, endorsed by or supported by Spotify AB. Controlling playback needs **Spotify Premium**.

## Tools

| Tool | What it does |
|---|---|
| `get_playback` | What is playing: track or episode, progress, device, volume, shuffle, repeat, context |
| `show_player` | Shows the player card, for when you ask to see or control the player |
| `play` | Resume, or play a URI or `open.spotify.com` link: a track or episode alone, an album, playlist, artist or show as a context (with `offset`), or a list of `uris`; optional `position_ms` |
| `pause`, `next_track`, `previous_track` | Basic transport |
| `seek` | Jump to a position, in ms |
| `set_volume` | 0–100 |
| `set_shuffle`, `set_repeat` | Shuffle on/off; repeat `track`, `context` or `off` |
| `list_devices` | Available devices with id, type, volume, and which is active |
| `transfer_playback` | Move playback to another device, playing or not |
| `add_to_queue`, `get_queue` | Queue a track or episode (`uri`) or a batch (`uris`) after manual requests and before the rest of the playing list, or see what is next |
| `start_session` | Replace the private Spotify MCP Session playlist with 1–100 tracks in `uris` and start playback on the optional `device_id` |
| `append_to_session` | Add 1–100 tracks in `uris` to the end of the active session playlist without restarting playback |
| `get_top_items` | Top `artists` or `tracks` by Spotify affinity, without play counts. Set `time_range` to `short_term` (4 weeks), `medium_term` (6 months, default) or `long_term` (about a year). Returns 10 by default, up to 50 |
| `get_recently_played` | Recent tracks and artists, newest first, with `played_at` and the playlist or album URI when available. Returns 10 by default, up to 50 |
| `search` | Catalog search (tracks, albums, artists, playlists, shows, episodes) that returns URIs for `play` |

Every player tool takes an optional `device_id`. Reads are marked read-only; player commands are marked non-destructive, so clients can let them run without asking each time.

In a client that shows [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview), such as claude.ai, `play` and `show_player` bring a **player card**: the cover, what is playing and where, and buttons to play, pause, skip, seek and set the volume. The buttons call the tools above. No other tool brings a card: while the card is on screen, it asks Spotify every 15 seconds and shows what changed. After 5 minutes with nothing playing and nothing new it stops, until you come back to it. Only the newest player in a chat stays open, and the ones before it fold into a line. Claude can list the player on its Artifacts page, to open it without asking.

## Extending a listening session

Ask to start a session when you want to extend a list later. Starting another session replaces its contents, including manual edits. The Worker saves the playlist ID per Spotify user in the existing KV namespace. It never selects a playlist by name. It checks ownership, privacy and collaboration before writing.

To keep the current track playing, ask to append to the session. This requires the session playlist as the current playback context. An ordinary `play` list cannot be converted in place. The device decides when it picks up playlist changes. Turn shuffle off for playlist order.

## How it works

- **Connect:** your client opens `/authorize` on the Worker, where you sign in as the owner through your OpenID Connect provider and allow the client before signing in to Spotify. Spotify returns to `/callback`; the Worker swaps the code for tokens and finishes the OAuth flow with your client. Only redirects to `claude.ai`, `claude.com`, `chatgpt.com`, or loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) can receive a code.
- **Scopes:** `user-read-playback-state`, `user-modify-playback-state`, `user-read-currently-playing`, `user-top-read` and `user-read-recently-played`. Sessions also request `playlist-read-private` to verify the playlist and `playlist-modify-private` to create and update it. Spotify grants access across private playlists. The connector only edits its own session playlist.
- **Upgrading:** existing connections keep working for playback and search. To enable sessions or missing history permissions, disconnect and reconnect the connector in your MCP client and approve the new Spotify permissions.
- **Tokens:** the Spotify access and refresh tokens live inside the OAuth grant in Workers KV, encrypted by [`workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider) with a key derived from the token your client holds. The Worker issues access tokens that expire just before Spotify's, so each client refresh also refreshes the Spotify token. A connection lasts while it is used: each refresh extends it by 90 days.
- **Who can connect:** only the account in `OWNER_ID`, which stays signed in for 30 days in that browser. In Development Mode, Spotify also only lets the users you add under **User Management** sign in to your app. For a stricter list, set `ALLOWED_SPOTIFY_USERS` to Spotify user IDs.
- **Errors:** Spotify's answers come back as plain messages the assistant can act on ("No active Spotify device… call list_devices", "Premium is required", rate limits with the retry time).

## Self-host

You need a Cloudflare account (Workers Free is enough), a Spotify **Premium** account, and Node.js 22+. No domain needed: the Worker runs on `workers.dev`.

### 1. Create the Spotify app

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Name and description: anything. **Which API/SDKs**: Web API.
3. **Redirect URI:** `https://spotify-mcp.<your-subdomain>.workers.dev/callback`. Your `workers.dev` subdomain is in the Cloudflare dashboard under **Workers & Pages** (right side). If you rename the Worker in `wrangler.jsonc`, use that name instead of `spotify-mcp`.
4. Save, then open **Settings** and copy the **Client ID** and **Client secret**.
5. Under **User Management**, add the name and Spotify e-mail of every account that will connect (yours too).

> [!IMPORTANT]
> Since February 2026, Development Mode apps need the app owner to have Premium, allow 5 users per app and one Development Mode app per developer, and `search` returns at most 10 results per type. See Spotify's [migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide).

### 2. Choose who signs you in

Any [OpenID Connect](https://openid.net/developers/how-connect-works/) provider that supports the code flow with PKCE works. The Worker trusts it to say who you are, and only one account, yours, gets in.

1. Create a client (web application) with the redirect URI `https://spotify-mcp.<your-subdomain>.workers.dev/auth/callback`. With Google, that is [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients).
2. In `wrangler.jsonc`, set `OIDC_ISSUER` to the provider's issuer (for Google, `https://accounts.google.com`) and `OIDC_CLIENT_ID` to the client's id. If the provider gives a client secret, it goes in the secret `OIDC_CLIENT_SECRET`.
3. Leave `OWNER_ID` as it is until the first deploy. Then open the address in step 5: the Worker refuses you and shows your account's id. Put that id in `OWNER_ID` and deploy again.

### 3. Configure and test

```sh
git clone https://github.com/<you>/spotify-mcp.git   # your fork
cd spotify-mcp
npm ci
cp .dev.vars.example .dev.vars   # test-only values
npm test                         # workerd tests against a simulated Spotify
```

In `wrangler.jsonc`, set `MCP_RESOURCE` to `https://spotify-mcp.<your-subdomain>.workers.dev/mcp`. It must have the same origin as the Redirect URI.

### 4. Deploy

```bash
npx wrangler login
npx wrangler deploy                              # creates the Worker and the OAUTH_KV namespace
npx wrangler secret put SPOTIFY_CLIENT_ID        # paste the Client ID
npx wrangler secret put SPOTIFY_CLIENT_SECRET    # paste the Client secret
npx wrangler secret put OIDC_CLIENT_SECRET       # only if your provider gave one
openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET   # signs your browser session
```

Open `https://spotify-mcp.<your-subdomain>.workers.dev/`: it shows the connector URL.

### 5. Connect

- **Claude (claude.ai, desktop, mobile):** Settings → Connectors → **Add custom connector**, URL `https://spotify-mcp.<your-subdomain>.workers.dev/mcp`. Click **Connect**, sign in as the owner, allow the client, then sign in to Spotify.
- **Claude Code:** `claude mcp add --transport http spotify https://spotify-mcp.<your-subdomain>.workers.dev/mcp`, then `/mcp` to sign in.
- **ChatGPT:** add a custom MCP connector at [ChatGPT Plugins](https://chatgpt.com/plugins) with the same URL and OAuth dynamic registration.

Spotify must be open on at least one device (phone, computer, speaker) for playback commands to have a target.

### Custom domain (optional)

Set `"workers_dev": false`, add `"routes": [{ "pattern": "spotify.example.com", "custom_domain": true }]`, change `MCP_RESOURCE` and both redirect URIs (Spotify's and your provider's) to that domain, and deploy again.

## Updates

Deploy the updated code to the same Worker. Keep its MCP URL, Spotify app,
and OAuth KV namespace. Code updates preserve existing grants. Reconnect if authorization expires,
is revoked or you request new Spotify permissions.

### From 0.1.0

The owner token is gone. Follow step 2, set `SESSION_SECRET`, deploy, and delete the old secret with `npx wrangler secret delete OWNER_TOKEN_SHA256`. Connected clients keep working. The deploy also deletes the `Enrollment` Durable Object, which only remembered that a token had been used.

## Shut down

1. Remove the app's access in Spotify: **Account → Manage apps**.
2. Disconnect the connector in your clients.
3. Optionally, delete the Worker and the app in the Spotify dashboard.

## Development

```sh
npm run typecheck   # generates worker-configuration.d.ts, then tsc
npm test            # vitest in workerd; Spotify is simulated in test/fake-spotify.ts
npm run build       # wrangler dry run
```

| Path | What it holds |
|---|---|
| `src/index.ts` | Worker entry: OAuth provider, token refresh, MCP endpoint |
| `src/auth.ts` | `/authorize` consent page, Spotify sign-in and `/callback` |
| `src/signin.ts`, `src/seal.ts` | The owner's sign-in and browser session |
| `src/mcp.ts` | MCP tools and their schemas |
| `src/player.ts` | The player card |
| `src/frame.ts` | The frame of the card: look, connection to the chat, folding |
| `src/icon.ts` | The server's icon |
| `src/spotify.ts` | Spotify Web API client, token exchange, URI parsing |
| `test/` | Tests and the simulated Spotify |

Read [CONTRIBUTING.md](CONTRIBUTING.md) before a pull request. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Security

The Worker holds Spotify tokens that can control your playback. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

## License

[MIT](LICENSE)
