// The player card, an MCP App. It shows what is playing and its buttons call
// the same tools the assistant has. Text reaches the page through textContent
// only, because names come from outside.
import { type Brand, framePage } from "./frame";

export const PLAYER_URI = "ui://spotify/player-v3.html";
/** Clients keep these from old conversations. They get the same card. */
export const OLD_PLAYER_URIS = ["ui://spotify/player.html", "ui://spotify/player-v2.html"];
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

const LOOK: Brand = { icon: icon(NOTE), brand: "light-dark(#0f7a36,#1ed760)", tint: "light-dark(#dff5e6,#1f3d2a)" };

const STYLE = `
.card h1 button { all:unset; width:fit-content; cursor:pointer }
.card:not([data-idle],[data-folded]) .names :is(button,p) { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden }
.card h1 button:hover { text-decoration:underline; text-underline-offset:3px }
.card h1 button:focus-visible { outline:2px solid var(--brand); border-radius:4px }
.card .pill { max-width:40%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.now { display:flex; gap:16px; align-items:center }
.now > div { flex:1; min-width:0; display:grid; gap:8px }
.cover { flex:none; width:112px; height:112px; border-radius:8px; background:var(--wash) }
.from { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; color:var(--soft) }
.from:empty { display:none }
.bar { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:10px; align-items:center; color:var(--soft); font-size:12px; font-variant-numeric:tabular-nums }
.card input[type=range] { width:100%; min-width:0; height:24px; margin:0; accent-color:var(--brand); cursor:pointer }
.controls { display:flex; align-items:center; gap:4px; margin-left:-10px }
.control { flex:none; display:grid; place-items:center; width:44px; height:44px; padding:0; border:0; border-radius:50%; background:transparent; color:inherit; cursor:pointer }
.control:hover:enabled { background:var(--wash) }
#previous svg { transform:scaleX(-1) }
#toggle { background:var(--brand); color:light-dark(#fff,#141413) }
#toggle:hover:enabled { filter:brightness(.93) }
.volume { flex:0 1 140px; min-width:0; margin-left:auto; display:flex; align-items:center; gap:8px; color:var(--soft) }
.volume svg { flex:none }
/* Nothing to play: one row, with its button beside the text. */
.card[data-idle] { flex-direction:row; align-items:center }
.card[data-idle] header { flex:1; min-width:0 }
.card[data-idle] .button { flex:none }
@container (max-width:430px) { .cover { width:88px; height:88px } }
`;

const BODY = `<div class="now" id="now" hidden>
<img class="cover" id="cover" alt="" hidden>
<div>
<p class="from" id="from"></p>
<div class="bar" id="bar"><span id="at"></span><input type="range" id="seek" min="0" step="1000" aria-label="Position"><span id="length"></span></div>
<div class="controls">
<button class="control" id="previous" aria-label="Previous">${icon(NEXT)}</button>
<button class="control" id="toggle"></button>
<button class="control" id="next" aria-label="Next">${icon(NEXT)}</button>
<label class="volume" id="volume-box">${icon(VOLUME, 20)}<input type="range" id="volume" min="0" max="100" aria-label="Volume"></label>
</div>
</div></div>`;

const SCRIPT = `
const PLAY = ${JSON.stringify(icon(PLAY))}, PAUSE = ${JSON.stringify(icon(PAUSE))};
const clock = (ms) => Math.floor(ms / 60000) + ":" + String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
/** The first sentence of an error: the rest tells the assistant what to do. */
const reason = (text) => text.split("\\n")[0].split(". ")[0].replace(/[.]$/, "");

let playing = null; // What Spotify said last,
let since = 0; //      and when it said so.
let asked = Infinity; // When Spotify was last asked. Infinity: an answer or a command is on its way.
let turn = 0; // An answer that a newer question or command overtook is dropped.
let starting = false; // Spotify took a play command and may still tell the item from before, so the card asks often.
let patience = 0; // Until when a card with nothing to show keeps looking.
let stirred = 0; // When something last changed here, or the owner came back to the card.
let dragging = false;
let busy = false;
let onScreen = true;
const position = () => (playing ? Math.min(playing.duration_ms, playing.progress_ms + (playing.is_playing ? Date.now() - since : 0)) : 0);

function moveBar() {
  if (!playing || dragging) return;
  $("seek").value = position();
  $("at").textContent = clock(position());
}

let shown = "";
function name(title, detail, device = "", tone = "", link = null) {
  const next = JSON.stringify([title, detail, device, tone, link]);
  if (next === shown) return; // Building the link again would take the focus from it.
  shown = next;
  stirred = Date.now();
  head(title, detail, device, tone);
  if (link) $("title").replaceChildren(make("button", { textContent: title, title: "Open in Spotify", onclick: () => app.openLink({ url: link }).catch(() => {}) }));
}

function idle(title, detail, again = true) {
  playing = null;
  $("now").hidden = true;
  $("actions").hidden = !again;
  $("card").dataset.idle = "";
  say("");
  name(title, detail);
}

function show(next) {
  if (Date.now() > patience) starting = false;
  // Until the device starts, Spotify reports nothing, or the item from before, paused.
  if (starting && !(next && (next.is_playing || playing))) return idle("Starting…", "The device can take some seconds.", false);
  if (!next) return idle("Nothing is playing", "Open Spotify on a device, then ask for a song.");
  playing = next;
  since = Date.now();
  delete $("card").dataset.idle;
  $("now").hidden = false;
  $("actions").hidden = true;
  say("");
  lock(false);
  name(next.title, next.by, next.device.name, next.is_playing ? "active" : "", next.link);
  $("pill").title = next.device.name;
  $("from").textContent = next.from && next.from !== next.title ? next.from : "";
  if ($("cover").getAttribute("src") !== next.cover) {
    $("cover").hidden = true;
    if (next.cover) $("cover").src = next.cover; else $("cover").removeAttribute("src");
  }
  $("seek").max = next.duration_ms;
  $("bar").hidden = !next.duration_ms;
  $("length").textContent = clock(next.duration_ms);
  $("toggle").innerHTML = next.is_playing ? PAUSE : PLAY;
  $("toggle").setAttribute("aria-label", next.is_playing ? "Pause" : "Play");
  $("volume-box").hidden = !next.can.volume;
  if (next.can.volume && !dragging) $("volume").value = next.device.volume_percent;
  moveBar();
}
$("cover").onload = () => { $("cover").hidden = false; };

function lock(is) {
  busy = is;
  const can = playing?.can ?? {};
  for (const id of ["toggle", "next", "previous", "seek"]) $(id).disabled = is || !can[id];
}

/** Asks again while Spotify still tells how things were before. */
async function refresh(isNew = () => true) {
  const mine = ++turn;
  asked = Infinity;
  try {
    for (const pause of [0, 500, 1000]) {
      await wait(pause);
      const now = (await call("get_playback")).structuredContent?.playing ?? null;
      if (folded || mine !== turn) return;
      if (isNew(now) || pause === 1000) { show(now); break; }
    }
  } catch (error) {
    if (folded || mine !== turn) return;
    starting = false;
    lock(false);
    if (playing) say(reason(error.message) + ".", "danger");
    else idle("Player", reason(error.message) + ".");
  }
  asked = Date.now();
}
$("again").onclick = async () => {
  const button = $("again");
  button.disabled = true;
  button.textContent = "Checking…";
  await refresh();
  button.disabled = false;
  button.textContent = "Check again";
};

async function act(tool, args, isNew) {
  if (busy) return;
  turn++;
  starting = false; // From here on, a paused item is the owner's doing.
  asked = Infinity;
  lock(true);
  try {
    await call(tool, args);
  } catch (error) {
    if (folded) return;
    lock(false);
    asked = Date.now();
    return say(reason(error.message) + ".", "danger");
  }
  await wait(300);
  await refresh(isNew);
  tell(playing ? "On the player card, the owner used " + tool + ". Now: " + playing.title + " by " + playing.by + (playing.is_playing ? ", playing." : ", paused.") : "Nothing is playing now.");
}

$("toggle").onclick = () => { const was = playing.is_playing; act(was ? "pause" : "play", {}, (now) => now?.is_playing === !was); };
$("next").onclick = () => { const { title } = playing; act("next_track", {}, (now) => now?.title !== title); };
$("previous").onclick = () => {
  const { title } = playing;
  // Some seconds into an item, Spotify goes back to its start instead.
  const restarts = position() > 3000;
  act("previous_track", {}, (now) => now?.title !== title || (restarts && now.progress_ms < 3000));
};
$("seek").oninput = () => { dragging = true; $("at").textContent = clock(Number($("seek").value)); };
$("seek").onchange = () => {
  dragging = false;
  const to = Number($("seek").value);
  act("seek", { position_ms: to }, (now) => Math.abs((now?.progress_ms ?? to) - to) < 5000);
};
$("volume").oninput = () => { dragging = true; };
$("volume").onchange = () => {
  dragging = false;
  if (!busy) asked = Date.now(); // The slider already shows the new volume, and Spotify may still tell the old one.
  call("set_volume", { volume_percent: Number($("volume").value) }).catch((error) => say(reason(error.message) + ".", "danger"));
};
// A slider let go where it started fires no change. Where there is one, it comes right after this.
for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(() => { dragging = false; }, 100));

/** How long the card waits before it asks by itself. */
function interval() {
  if (starting || (!playing && Date.now() < patience)) return 2500;
  // The assistant can start music without a new card, so a silent player looks too, for a while.
  if (!playing?.is_playing) return Date.now() - stirred < 300000 ? 15000 : Infinity;
  const left = playing.duration_ms - playing.progress_ms;
  return left > 0 ? Math.min(15000, left + 1000) : 15000;
}
/** Only a card on screen asks. */
function look(after) {
  if (!folded && !dragging && onScreen && !document.hidden && Date.now() - asked >= after) refresh();
}
const stir = () => { stirred = Date.now(); look(3000); };
setInterval(() => { moveBar(); look(interval()); }, 500);
document.addEventListener("visibilitychange", stir);
$("card").onpointerenter = stir;
new IntersectionObserver((entries) => { onScreen = entries.at(-1).isIntersecting; stir(); }).observe($("card"));

let started = false;
app.ontoolcancelled = () => { if (!started) fold("Player", "cancelled"); };
app.ontoolresult = async (result) => {
  if (started) return;
  started = true;
  if (result.isError) {
    const why = reason(result.content?.[0]?.text ?? "Spotify refused");
    return fold("Player", why.startsWith("Spotify") ? why : why[0].toLowerCase() + why.slice(1), "danger");
  }
  const { playing: then = null, starting: slow, at = 0 } = result.structuredContent ?? {};
  // The first cards did not say when they were made, so they cannot tell which of them is the newest.
  if (result.structuredContent && !at) return fold("Player", "from an earlier version");
  newest("spotify-player", at, () => fold("Player", "moved to the card below"));
  patience = Date.now() + 30000;
  // A conversation opened again repeats its old result, so ask first. A newer
  // card gets a moment to answer, which spares the question.
  if (Math.abs(Date.now() - at) > 10000) {
    await wait(200);
    if (!folded) refresh();
    return;
  }
  starting = slow === true;
  show(then);
  asked = Date.now();
};
`;

export const playerHtml = (origin: string) =>
  framePage(origin, LOOK, { name: "Player", version: "2.0.0", style: STYLE, body: BODY, actions: `<button class="button" id="again">Check again</button>`, script: SCRIPT });
