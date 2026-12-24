// The player card, an MCP App. It shows what is playing and its buttons call
// the same tools the assistant has. Text reaches the page through textContent
// only, because names come from outside.
export const PLAYER_URI = "ui://spotify/player-v2.html";
export const APP_SCRIPT_PATH = "/ui/mcp-app.js";
/** Where Spotify serves its covers. */
export const COVERS = "https://i.scdn.co";

/** What get_playback tells the card. */
export type Playing = {
  title: string;
  by: string;
  from: string | null;
  link: string | null;
  cover: string | null;
  is_playing: boolean;
  progress_ms: number;
  duration_ms: number;
  device: { name: string; volume_percent: number | null };
  /** What Spotify allows right now: ads and some devices take controls away. */
  can: { toggle: boolean; next: boolean; previous: boolean; seek: boolean; volume: boolean };
};

const icon = (path: string, size = 24) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor">${path}</svg>`;
const PLAY = `<path d="M8 5.2v13.6a.7.7 0 0 0 1.07.6l10.7-6.8a.7.7 0 0 0 0-1.2L9.07 4.6A.7.7 0 0 0 8 5.2Z"/>`;
const PAUSE = `<path d="M7.5 4.5h2a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Zm7 0h2a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Z"/>`;
const NEXT = `<path d="M5 5.6v12.8a.7.7 0 0 0 1.08.6L16 12.7V18a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1a1 1 0 0 0-1 1v5.3L6.08 5A.7.7 0 0 0 5 5.6Z"/>`;
const NOTE = `<path d="M19.2 3.1 9.6 5.2a.8.8 0 0 0-.6.8v9.3a3.4 3.4 0 1 0 2 3.1V9.6l7-1.5v5.2a3.4 3.4 0 1 0 2 3.1V3.9a.8.8 0 0 0-.8-.8Z"/>`;
const VOLUME = `<path d="M11.4 4.3 6.9 8H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.9l4.5 3.7a.7.7 0 0 0 1.1-.5V4.8a.7.7 0 0 0-1.1-.5Zm4.1 3.6a.9.9 0 0 0-.4 1.7 2.8 2.8 0 0 1 0 4.8.9.9 0 1 0 .9 1.5 4.6 4.6 0 0 0 0-7.8.9.9 0 0 0-.5-.2Z"/>`;

const STYLE = `
:root { color-scheme:light dark }
body { margin:0 }
.player {
  --ink:var(--color-text-primary,light-dark(#17201a,#f0f4f1));
  --soft:var(--color-text-secondary,light-dark(#566159,#aab6ae));
  --line:var(--color-border-tertiary,light-dark(#e0e6e1,#38423b));
  --paper:var(--color-background-primary,light-dark(#fff,#1c231e));
  --wash:var(--color-background-secondary,light-dark(#f3f7f4,#273029));
  --brand:light-dark(#0f7a36,#1ed760);
  --tint:light-dark(#dff5e6,#1f3d2a);
  display:flex; flex-direction:column; gap:16px; container-type:inline-size;
  padding:clamp(14px,4vw,22px); border:1px solid var(--line); border-radius:18px;
  background:var(--paper); color:var(--ink); overflow-wrap:anywhere;
  font:14px/1.5 var(--font-sans,system-ui,sans-serif);
}
.player * { box-sizing:border-box }
.player :is(h1,p) { margin:0 }
.player :is(header,.brand,.device,.controls,.volume) { display:flex; align-items:center; gap:10px }
.player header { justify-content:space-between; flex-wrap:wrap }
.player .brand { font-weight:650; letter-spacing:-.01em }
.player .brand svg { width:34px; height:34px; padding:8px; border-radius:10px; background:var(--tint); color:var(--brand) }
.player .device { max-width:60%; padding:4px 10px; border-radius:20px; background:var(--wash); color:var(--soft); font-size:12px }
.player .now { display:flex; gap:20px; align-items:center }
.player .now > div { flex:1; min-width:0; display:grid; gap:14px }
.player .cover { width:176px; height:176px; border-radius:6px; background:var(--wash) }
.player h1 { font-size:20px; line-height:1.28; letter-spacing:-.03em; font-weight:650 }
.player h1 button { all:unset; cursor:pointer }
.player h1 button:hover { text-decoration:underline; text-underline-offset:3px }
.player .by { color:var(--soft) }
.player .bar { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:10px; align-items:center; color:var(--soft); font-size:12px; font-variant-numeric:tabular-nums }
.player input[type=range] { width:100%; height:24px; margin:0; accent-color:var(--brand); cursor:pointer }
.player .controls { justify-content:space-between }
.player .controls > div { display:flex; align-items:center; gap:6px; margin-left:-10px }
.player button.icon { display:grid; place-items:center; width:44px; height:44px; padding:0; border:0; border-radius:50%; background:transparent; color:inherit; cursor:pointer }
.player button.icon:hover:enabled { background:var(--wash) }
.player #previous svg { transform:scaleX(-1) }
.player #toggle { background:var(--brand); color:light-dark(#fff,#0b1a10) }
.player #toggle:hover:enabled { background:var(--brand); filter:brightness(.93) }
.player .volume { width:140px; color:var(--soft) }
.player .volume svg { flex:none }
.player :disabled { opacity:.4; cursor:default }
.player :focus-visible { outline:2px solid var(--brand); outline-offset:3px; border-radius:4px }
.player button.icon:focus-visible { border-radius:50% }
.player .notice { display:flex; flex-wrap:wrap; gap:8px 16px; align-items:center; justify-content:space-between; border-radius:12px; padding:12px 14px; background:var(--wash) }
.player .notice[data-tone=danger] { color:light-dark(#972138,#ffb6c1); background:light-dark(#ffeef1,#49212e) }
.player .notice button { min-height:36px; padding:4px 12px; border:1px solid currentColor; border-radius:9px; background:transparent; color:inherit; font:inherit; font-weight:550; cursor:pointer }
.player [hidden] { display:none !important }
@container (max-width:430px) {
  .player .now { flex-wrap:wrap; gap:14px }
  .player .cover { width:88px; height:88px }
  .player .now > div { display:contents }
  .player .names { flex:1; min-width:0 }
  .player :is(.bar,.controls) { flex:1 0 100% }
}
`;

export const playerHtml = (origin: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Player</title>
<style>${STYLE}</style></head>
<body><main class="player" id="player" aria-busy="true">
<header><div class="brand">${icon(NOTE)}Spotify</div><span class="device" id="device" hidden></span></header>
<div class="now" id="now" hidden>
<img class="cover" id="cover" alt="" hidden>
<div>
<div class="names"><h1><button id="title"></button></h1><p class="by" id="by"></p><p class="by" id="from"></p></div>
<div class="bar"><span id="at"></span><input type="range" id="seek" min="0" step="1000" aria-label="Position"><span id="length"></span></div>
<div class="controls"><div>
<button class="icon" id="previous" aria-label="Previous">${icon(NEXT)}</button>
<button class="icon" id="toggle"></button>
<button class="icon" id="next" aria-label="Next">${icon(NEXT)}</button>
</div><label class="volume" id="volume-box">${icon(VOLUME, 20)}<input type="range" id="volume" min="0" max="100" aria-label="Volume"></label></div>
</div></div>
<div class="notice" id="notice" role="status">Loading…</div>
</main><script type="module">
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from ${JSON.stringify(origin + APP_SCRIPT_PATH)};
const PLAY = ${JSON.stringify(icon(PLAY))}, PAUSE = ${JSON.stringify(icon(PAUSE))};
const $ = (id) => document.getElementById(id);
const app = new App({ name: "Spotify player", version: "1.0.0" }, {}, { autoResize: true });
const style = (context) => {
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context?.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
};
app.onhostcontextchanged = style;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const clock = (ms) => Math.floor(ms / 60000) + ":" + String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
const say = (text, tone = "", retry = false) => {
  $("notice").hidden = !text;
  $("notice").dataset.tone = tone;
  $("notice").textContent = text;
  if (retry) $("notice").append(Object.assign(document.createElement("button"), { textContent: "Check again", onclick: () => refresh() }));
};

let playing = null; // What Spotify said last,
let since = 0; //      and when it said so.
let dragging = false;
let busy = false;
const position = () => (playing ? Math.min(playing.duration_ms, playing.progress_ms + (playing.is_playing ? Date.now() - since : 0)) : 0);

function moveBar() {
  if (!playing || dragging) return;
  $("seek").value = position();
  $("at").textContent = clock(position());
}

let retired = false; // A newer card took over.
let starting = false; // Spotify took a play command and has not started yet.

function show(next) {
  if (retired) return;
  playing = next;
  since = Date.now();
  $("player").removeAttribute("aria-busy");
  $("now").hidden = $("device").hidden = !next;
  lock(false);
  if (!next) {
    if (starting) say("Waiting for Spotify to start.");
    else say("Nothing is playing. Open Spotify on a device, then ask for a song.", "", true);
    return;
  }
  starting = false;
  say("");
  $("title").textContent = next.title;
  $("title").disabled = !next.link;
  $("by").textContent = next.by;
  $("from").textContent = next.from && next.from !== next.title ? next.from : "";
  $("device").textContent = next.device.name;
  if ($("cover").getAttribute("src") !== next.cover) {
    $("cover").hidden = true;
    if (next.cover) $("cover").src = next.cover; else $("cover").removeAttribute("src");
  }
  $("seek").max = next.duration_ms;
  $("seek").style.visibility = next.duration_ms ? "" : "hidden";
  $("length").textContent = clock(next.duration_ms);
  $("toggle").innerHTML = next.is_playing ? PAUSE : PLAY;
  $("toggle").setAttribute("aria-label", next.is_playing ? "Pause" : "Play");
  $("volume-box").hidden = !next.can.volume;
  if (next.can.volume) $("volume").value = next.device.volume_percent;
  moveBar();
}
$("cover").onload = () => { $("cover").hidden = false; };

function lock(is) {
  busy = is;
  const can = playing?.can ?? {};
  for (const id of ["toggle", "next", "previous", "seek"]) $(id).disabled = is || !can[id];
}

async function call(name, args = {}) {
  const answer = await app.callServerTool({ name, arguments: args });
  if (answer.isError) throw new Error(answer.content?.[0]?.text ?? "Spotify refused.");
  return answer;
}

/** An idle device takes some seconds to start, so a card with nothing to show looks again for half a minute. */
async function watch() {
  for (let i = 0; i < 12 && !playing && !retired; i++) {
    await wait(2500);
    if (playing || document.hidden) continue;
    const now = await call("get_playback").then((answer) => answer.structuredContent?.playing, () => null);
    if (now && !playing) show(now);
  }
  starting = false;
  if (!playing && !retired && $("notice").dataset.tone !== "danger") show(null);
}

/** Asks again while Spotify still tells how things were before. */
async function refresh(isNew = () => true) {
  try {
    for (const pause of [0, 500, 1000]) {
      await wait(pause);
      const now = (await call("get_playback")).structuredContent?.playing ?? null;
      if (isNew(now) || pause === 1000) return show(now);
    }
  } catch (error) {
    if (retired) return;
    lock(false);
    say(error.message, "danger", true);
  }
}

async function act(name, args, isNew) {
  if (busy) return;
  lock(true);
  try {
    await call(name, args);
  } catch (error) {
    lock(false);
    return say(error.message, "danger", true);
  }
  await wait(300);
  await refresh(isNew);
  const text = playing ? "On the player card, the owner used " + name + ". Now: " + playing.title + " by " + playing.by + (playing.is_playing ? ", playing." : ", paused.") : "Nothing is playing now.";
  app.updateModelContext({ content: [{ type: "text", text }] }).catch(() => {});
}

$("toggle").onclick = () => { const was = playing.is_playing; act(was ? "pause" : "play", {}, (now) => now?.is_playing === !was); };
$("next").onclick = () => { const { title } = playing; act("next_track", {}, (now) => now?.title !== title); };
$("previous").onclick = () => {
  const { title } = playing;
  // Some seconds into an item, Spotify goes back to its start instead.
  const restarts = position() > 3000;
  act("previous_track", {}, (now) => now?.title !== title || (restarts && now.progress_ms < 3000));
};
$("title").onclick = () => app.openLink({ url: playing.link }).catch(() => {});
$("seek").oninput = () => { dragging = true; $("at").textContent = clock(Number($("seek").value)); };
$("seek").onchange = () => {
  dragging = false;
  const to = Number($("seek").value);
  act("seek", { position_ms: to }, (now) => Math.abs((now?.progress_ms ?? to) - to) < 5000);
};
// The slider already shows the new volume: no need to ask Spotify again.
$("volume").onchange = () => call("set_volume", { volume_percent: Number($("volume").value) }).catch((error) => say(error.message, "danger"));

// Only a card on screen asks Spotify by itself, and only when the item ends.
let asked = false;
setInterval(() => {
  if (retired) return;
  moveBar();
  const ended = playing?.is_playing && playing.duration_ms && position() >= playing.duration_ms;
  if (!ended) asked = false;
  else if (!asked && !busy && !document.hidden) { asked = true; wait(1000).then(() => refresh()); }
}, 500);
document.addEventListener("visibilitychange", () => { if (!document.hidden && playing && !busy && !retired) refresh(); });

function retire() {
  retired = true;
  $("now").hidden = $("device").hidden = true;
  say("There is a newer player below.");
}
/** Each call of the tools brings another card. They compare the time of their results. */
function elect(at) {
  const channel = new BroadcastChannel("spotify-player");
  channel.onmessage = ({ data }) => {
    if (data > at) retire();
    else if (data < at) channel.postMessage(at);
  };
  channel.postMessage(at);
}

let started = false;
app.ontoolresult = (result) => {
  if (started) return;
  started = true;
  if (result.isError) {
    $("player").removeAttribute("aria-busy");
    return say(result.content?.[0]?.text ?? "Spotify refused.", "danger", true);
  }
  // Show at once what the tool said, then ask: an old conversation shows how
  // things were then.
  starting = result.structuredContent?.starting === true;
  show(result.structuredContent?.playing ?? null);
  try { elect(result.structuredContent?.at ?? 0); } catch { /* A client without channels shows every player. */ }
  refresh().then(() => { if (!playing) watch(); });
};
app.connect().then(() => style(app.getHostContext()), () => say("The player is not available here. Ask in the chat instead.", "danger"));
</script></body></html>`;
