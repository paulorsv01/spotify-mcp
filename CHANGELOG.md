# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `start_session` and `append_to_session` use a private playlist you can extend during playback. Reconnect for private playlist permissions. `add_to_queue` also accepts batches for playing next.
- `get_top_items` and `get_recently_played` show your top artists or tracks and recent plays. Reconnect to grant access to listening history.
- A player card in clients that show MCP Apps, such as claude.ai: cover, item, device, and buttons to play, pause, skip, seek and set the volume. It comes with `play` and with the new tool `show_player`, and Claude can list it on its Artifacts page. It keeps itself up to date while it is on screen. Only the newest player in a chat stays open: the others, and a `play` that failed, fold into a line. The Worker configuration needs the `rules` line of `wrangler.jsonc`.
- An icon for the server.
- `play` waits until the device starts and answers with what is playing.

### Changed

- **Breaking:** you sign in through an OpenID Connect provider instead of pasting an owner token. Set `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OWNER_ID` and the secret `SESSION_SECRET`. Connected clients keep working.

### Removed

- The single-use enrollment lock and its Durable Object. Only the owner's account can connect a client now.

## [0.1.0] - 2026-12-13

First public release, under the MIT license.

### Added

- Remote MCP server on Cloudflare Workers Free that controls Spotify playback with the owner's own Spotify app.
- OAuth for MCP clients (claude.ai, ChatGPT, loopback CLIs) chained to Spotify sign-in, with Spotify token refresh on every client refresh.
- Tools: `get_playback`, `play` (resume, URI or link, context with offset, list of URIs), `pause`, `next_track`, `previous_track`, `seek`, `set_volume`, `set_shuffle`, `set_repeat`, `list_devices`, `transfer_playback`, `add_to_queue`, `get_queue`, `search`.
- Optional `ALLOWED_SPOTIFY_USERS` allowlist.
- Tests against a simulated Spotify, CI, self-hosting guide, contributing guide and security policy.

[Unreleased]: https://github.com/paulorsv01/spotify-mcp/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/paulorsv01/spotify-mcp/releases/tag/v0.1.0
