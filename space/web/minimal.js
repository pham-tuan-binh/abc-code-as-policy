// The viewer. Left, the episode in a panel: the state and Reset, the turns (the task, the start, then each
// turn's plan, code and what came back), and the view's own controls. Right, the robot: three cameras drawn
// in the browser from the simulator state, and each arm's joints. Two views share all of it: the replay of a
// recorded episode (the episode picker on top, play and the timeline below; the turns follow the playhead) and
// the live simulator (a guide before the first episode, then a task, a player, the model's endpoint when the
// model plays, and Run; the turns arrive one by one from the server).
import { GLViews } from "./engine.js";
import { LiveClient, Recordings, api, collectImages, frameAt, loadConfig, params, runningMotion, storage } from "./data.js";
import { JointPlot } from "./jointplot.js";
import { Picker } from "./picker.js";
import { link, mountShell } from "./shell.js";
import { splitter } from "./splitter.js";
import { Strip } from "./strip.js";
import { esc } from "./text.js";
import { Column } from "./turns.js";

const $ = (id) => document.getElementById(id);
const GAP = 12;        // the one spacing step, as in base.css
const MAX_TURNS = 20;  // the contract's cap on an episode

const state = {
  config: {}, index: [], mode: "replay",
  id: "",       // the recorded episode opened last
  rec: null, ep: null, scene: null, timeline: null, base: "", spans: [],  // the episode on screen
  frame: 0, playing: false,
  ended: false, // at the last frame
  phase: "",    // what is on its way, while it is: "Loading the scene", "Starting the simulator", ...
  progress: null,  // how far a load is, 0 to 1, when that is known
  error: null,  // [what, detail] when the last thing asked for failed
};
const recordings = () => (state.recordings ||= new Recordings(state.config));
const client = new LiveClient();

// --------------------------------------------------------------------------- the header and its views
const menu = {
  current: "episodes", live: false, episode: "",
  onLive: () => openLive(), onEpisodes: () => state.mode === "replay" || open(state.id || state.index[0]?.id),
};
const shell = mountShell($("site"), menu);

// --------------------------------------------------------------------------- the state box
// The one place a state is said: a turning arc while something is on its way or runs, a check, a cross. A
// replay says how the episode ended once the playhead is at its end, a live episode once it is over.
const ICONS = {
  loading: '<path d="M14 8a6 6 0 1 1-6-6"/>',
  ok: '<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.8 1.8 3.2-3.5"/>',
  error: '<circle cx="8" cy="8" r="6"/><path d="m6 6 4 4M10 6l-4 4"/>',
};
function say() {
  const outcome = (state.mode === "live" || state.ended) && state.ep?.outcome.replayed;
  const [text, tone, icon, detail] =
    state.error ? [state.error[0], "bad", "error", state.error[1]]
    : state.phase ? [state.phase, state.phase === "Running" ? "run" : "", "loading"]
    : state.playing && state.mode === "replay" ? ["Playing", "run", "loading"]
    : outcome ? (outcome.success ? ["Succeeded", "ok", "ok"] : ["Failed", "bad", "error"])
    : ["Ready", "ok", "ok"];
  const box = $("state"), svg = box.firstElementChild;
  box.className = `state label ${tone}`;
  box.title = detail || "";
  svg.innerHTML = ICONS[icon];
  svg.classList.toggle("turning", icon === "loading");
  box.lastElementChild.textContent = text;
  // A load whose size is known fills a line along the box's lower edge.
  box.style.setProperty("--progress", state.phase && state.progress != null ? String(state.progress) : "0");
  $("play").disabled = !state.timeline;
  showFeeds();
  const live = state.mode === "live", busy = live && Boolean(state.phase);
  $("run").textContent = busy ? "Stop" : "Run";
  $("run").className = busy ? "button strong" : "button primary";
  $("live").classList.toggle("busy", busy);
  // Live before its first episode: the guide stands where the turns will be.
  const idle = live && !state.ep && !busy;
  $("guide").hidden = !idle; $("column").hidden = idle;
  $("reset").disabled = idle;
  for (const option of $("player").children) option.setAttribute("aria-checked", String(option.dataset.value === player));
  $("endpoint").hidden = player !== "model";
  const [noteTone, note] = modelNote();
  $("model-note").className = `note ${noteTone}`;
  $("model-note").textContent = note;
  $("play").innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${state.playing ? '<path d="M5.5 3.5v9M10.5 3.5v9"/>' : '<path d="M5 3.5v9l7.5-4.5z"/>'}</svg>`;
  $("play").setAttribute("aria-label", state.playing ? "Pause" : "Play");
}

// --------------------------------------------------------------------------- the panel and the stage
const column = new Column($("column"));
const strip = new Strip($("track"), (t) => { if (state.timeline) { pause(); seek(frameAt(state.timeline.times, t)); } });
const main = $("main"), stage = $("stage");

// The panel's width drags, 320px to 60% of the page, and is remembered.
let panelWidth = Number(storage.get("abc-panel-width")) || 440;
const panelSplit = splitter(main, {
  vertical: true,
  onDrag: (x, total) => setPanelWidth(Math.min(Math.max(x - GAP - GAP / 2, 320), total * 0.6)),
  onDone: () => storage.set("abc-panel-width", String(panelWidth)),
});
function setPanelWidth(w) {
  panelWidth = w;
  main.style.setProperty("--panel-w", `${w}px`);
  panelSplit.place(GAP + w + GAP / 2);
}
setPanelWidth(panelWidth);

// One camera large (the top one unless another is picked), the other two stacked at its right; clicking a
// small one makes it the large one. Every camera keeps its element: only its place in the grid moves.
const gl = new GLViews($("gl"), stage);
const cameras = [...stage.querySelectorAll(".camera")];
const feeds = cameras.map((tile) => ({ el: tile.querySelector(".feed"), camera: tile.dataset.camera, enabled: true, cover: true }));
gl.targets.push(...feeds);
function pickCamera(name) {
  let row = 1;
  for (const tile of cameras) {
    const large = tile.dataset.camera === name;
    tile.classList.toggle("large", large);
    tile.style.gridRow = large ? "" : String(row++);
    tile.title = large ? "" : `Show ${tile.querySelector(".chip").textContent} large`;
  }
  storage.set("abc-camera-main", name);
  gl.request();
}
for (const tile of cameras) tile.onclick = () => tile.classList.contains("large") || pickCamera(tile.dataset.camera);
pickCamera(cameras.some((t) => t.dataset.camera === storage.get("abc-camera-main")) ? storage.get("abc-camera-main") : "top");

// The large camera starts whole at the feeds' 4:3; dragging the boundary to the plots gives either more
// height, and the cameras then fill theirs. Double-click restores 4:3.
function setCamerasHeight(h) {
  stage.classList.toggle("sized", h != null);
  if (h == null) stage.style.removeProperty("--cameras-h"); else stage.style.setProperty("--cameras-h", `${h}px`);
}
const stageSplit = splitter(stage, {
  vertical: false,
  onDrag: (y, total) => setCamerasHeight(Math.round(Math.min(Math.max(y - GAP / 2, 120), total - GAP - 160))),
  onDone: () => stage.classList.contains("sized") && storage.set("abc-camera-height", stage.style.getPropertyValue("--cameras-h").replace("px", "")),
  onReset: () => { setCamerasHeight(null); try { localStorage.removeItem("abc-camera-height"); } catch { /* private mode */ } },
});
setCamerasHeight(Number(storage.get("abc-camera-height")) || null);
new ResizeObserver(() => { stageSplit.place($("cameras").offsetHeight + GAP / 2); gl.request(); }).observe($("cameras"));

// A camera tile is clear over the canvas while there is a picture; otherwise it says why not. While an
// episode loads it says so, over the frame recorded at the episode's start where that camera has one.
function showFeeds() {
  const on = Boolean(state.scene) && !gl.failed;
  const loading = !on && !gl.failed && Boolean(state.phase);
  for (const tile of cameras) {
    const none = tile.querySelector(".none");
    const first = loading && state.mode === "replay" && state.ep?.reset_images.find((im) => im.camera.startsWith(tile.dataset.camera));
    tile.classList.toggle("on", on);
    tile.classList.toggle("loading", loading);
    tile.querySelector(".feed").style.backgroundImage = first ? `url("${first.url || `${state.base}/${first.path}`}")` : "";
    none.classList.toggle("shimmer", loading);
    none.textContent = gl.failed ? "no webgl" : loading ? "loading" : "no signal";
  }
}

// What each arm's plot draws, as values at a frame: its arm joints' angles (radians) from the qpos row, the
// joints found by name in the MuJoCo model, then its gripper's opening (0 closed, 1 open) as recorded with
// the episode (the browser's model keeps no joint ranges to scale a finger joint by).
const plots = { left: new JointPlot($("plot-left")), right: new JointPlot($("plot-right")) };
function armFields(scene, side) {
  const arm = scene.joints().filter((j) => new RegExp(`^${side}_joint\\d+$`).test(j.name))
    .map((j) => ({ name: j.name.replace(/^.*_joint/, "j"), value: (f) => state.timeline.row(f)[j.adr] }));
  return [...arm, { name: "gripper", value: (f) => state.ep.series?.[`gripper_${side}`]?.[f] }];
}

// --------------------------------------------------------------------------- the episode on screen
// Show an episode (a recording, or a live session as far as it got) at a frame.
function show(view, frame = 0) {
  Object.assign(state, view);
  gl.setScene(view.scene);
  for (const side of ["left", "right"]) plots[side].setFields(armFields(view.scene, side));
  showFeeds();
  refresh(frame);
}

// Nothing on screen: no turns, no picture, empty plots.
function clear() {
  pause();
  Object.assign(state, { rec: null, ep: null, scene: null, timeline: null, spans: [], frame: 0, ended: false, progress: null });
  gl.setScene(null);
  showFeeds();
  column.set([], false);
  shownKey = "";
  for (const side of ["left", "right"]) plots[side].set(null, 0);
}

// Each turn's first and last frame; a turn that ran no cell sits where the one before it ended.
function spansOf(ep) {
  let at = 0;
  return ep.turns.map((t) => { const span = t.frames || [at, at]; at = span[1]; return span; });
}

// An episode whose scene is still loading: its task and what the model started from, as at its first frame.
function preview(ep, base) {
  Object.assign(state, { ep, base, spans: spansOf(ep), frame: 0 });
  shownKey = "";
  showTurns();
}

// Take in the episode's turns (a live session grows) and go to a frame.
function refresh(frame) {
  const { ep, timeline } = state;
  state.spans = spansOf(ep);
  const T = (f) => timeline.times[Math.max(0, Math.min(timeline.n - 1, f))];
  strip.set({
    duration: timeline.times[timeline.n - 1],
    turns: state.spans.map(([f0, f1]) => ({ t0: T(f0), t1: T(f1) })),
    ticks: collectImages(ep).map((im) => im.time_s),
  });
  shownKey = "";
  seek(frame);
}

function seek(f) {
  const tl = state.timeline;
  if (!tl || !tl.n) return;
  state.frame = Math.max(0, Math.min(tl.n - 1, Math.round(f)));
  state.scene.setQpos(tl.row(state.frame));
  gl.request();
  const t = tl.times[state.frame];
  let turn = -1;
  state.spans.forEach(([f0], i) => { if (state.frame > f0) turn = i; });
  strip.mark(t, turn);
  $("time").textContent = `${t.toFixed(1)} s`;
  for (const side of ["left", "right"]) plots[side].set(tl, state.frame);
  showTurns();
  const ended = state.frame === tl.n - 1;
  if (ended !== state.ended) { state.ended = ended; say(); }
}

// The task's first sentence: what to do. Full tasks put the request after "Task:" (and run into the next
// sentence without a full stop).
function goal(text) {
  const m = text.match(/Task:\s*(.+?)(?:\.(?=\s|$)|\s(?=[A-Z][a-z]))/);
  const g = m ? m[1] : (text.match(/^.*?[.!?](?=\s|$)/) || [text])[0];
  return g.charAt(0).toUpperCase() + g.slice(1).replace(/[^.!?]$/, "$&.");
}

// The episode as the column's items. A replay shows it as it happened up to the playhead: the turns whose
// cell has started, the running one without its result. A live episode shows every turn that came back.
let shownKey = "";
function showTurns() {
  const { ep, frame, spans } = state, replay = state.mode === "replay";
  const started = ep.turns.filter((t, i) => !replay || frame > spans[i][0] || frame >= spans[i][1]);
  const last = started.at(-1), running = replay && last && frame < spans[started.length - 1][1];
  const line = running ? runningMotion(last, frame, true).line : -1;
  const busy = replay ? Boolean(running) : Boolean(state.phase);
  const key = `${ep.turns.length}|${started.length}|${running}|${line}|${busy}`;
  if (key === shownKey) return;
  shownKey = key;
  const frames = (images) => images.map((im) => ({
    src: im.url || `${state.base}/${im.path}`,
    tag: `${im.camera.replace("_", " ")}${im.label && !/^auto:|^wrist$/.test(im.label) ? ` · ${im.label}` : ""}`,
  }));
  const items = [
    { kind: "user", id: "task", text: goal(ep.instruction) },
    { kind: "cell", id: "start", n: 0, code: "", text: ep.instruction, images: frames(ep.reset_images) },
  ];
  for (const t of started) {
    const done = (t.recorded || "").match(/^done\(\) called:?[ \t]*(.*)$/m);
    items.push({ kind: "agent", id: `plan${t.turn}`, text: t.plan || "" });
    items.push({
      kind: "cell", id: `cell${t.turn}`, n: t.turn, code: t.cell || "", running: t === last && Boolean(running), line,
      status: t.status, text: t.recorded || "", done: done ? done[1] : null, images: frames(t.images),
    });
  }
  column.set(items, busy);
}

// --------------------------------------------------------------------------- replay
const picker = new Picker($("picker"), (id) => open(id));

async function open(id, atTime = 0) {
  const rec = state.index.find((e) => e.id === id);
  if (!rec) return;
  await leaveLive();
  clear();
  Object.assign(state, { mode: "replay", id, phase: "Loading the episode", progress: 0, error: null });
  Object.assign(menu, { current: "episodes", episode: id });
  shell.update();
  picker.set(state.index, id);
  $("picker").hidden = false; $("live").hidden = true; $("replay-row").hidden = false;
  history.replaceState(null, "", link({ r: id }));
  say();
  const mine = () => state.mode === "replay" && state.id === id;  // not once another one, or live, was opened
  try {
    const ep = await recordings().episode(rec);
    if (!mine()) return;
    preview(ep, recordings().base(rec));
    const view = await recordings().load(rec, (phase, progress) => { if (mine()) { Object.assign(state, { phase, progress }); say(); } });
    if (!mine()) return;
    Object.assign(state, { phase: "", progress: null });
    show(view, frameAt(view.timeline.times, atTime));
  } catch (e) {
    if (!mine()) return;
    Object.assign(state, { phase: "", progress: null, error: ["Not loaded", e.message] });
  }
  say();
}

let last = 0, clock = 0;
function tick(now) {
  if (!state.playing) return;
  const tl = state.timeline, end = tl.times[tl.n - 1];
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
  last = now;
  // A live turn's motion plays in at most a second and a half, so the picture keeps up with the turns.
  clock += dt * (state.mode === "live" ? Math.max(1, (end - clock) / 1.5) : 1);
  if (clock >= end) { seek(tl.n - 1); pause(); return; }
  const f = frameAt(tl.times, clock);
  if (f !== state.frame) seek(f);
  requestAnimationFrame(tick);
}
function play() {
  if (!state.timeline || state.playing) return;
  if (state.mode === "replay" && state.frame >= state.timeline.n - 1) seek(0);
  state.playing = true; clock = state.timeline.times[state.frame]; last = 0;
  say();
  requestAnimationFrame(tick);
}
function pause() {
  state.playing = false;
  say();
}
function stepTurn(dir) {
  pause();
  const starts = state.spans.map(([f0]) => f0 + 1);
  const next = dir > 0 ? starts.find((s) => s > state.frame) : [0, ...starts].filter((s) => s < state.frame).at(-1);
  seek(next ?? (dir > 0 ? state.timeline.n - 1 : 0));
}
$("play").onclick = () => (state.playing ? pause() : play());

document.addEventListener("keydown", (e) => {
  if (state.mode !== "replay" || !state.timeline || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest("input, select, textarea, a, [role=listbox]") || (e.key === " " && e.target.closest("button"))) return;  // theirs
  const jump = e.shiftKey ? 10 : 1;
  const act = {
    " ": () => (state.playing ? pause() : play()),
    ArrowLeft: () => { pause(); seek(state.frame - jump); }, ArrowRight: () => { pause(); seek(state.frame + jump); },
    "[": () => stepTurn(-1), "]": () => stepTurn(1),
    Home: () => { pause(); seek(0); }, End: () => { pause(); seek(state.timeline.n - 1); },
  }[e.key];
  if (act) { e.preventDefault(); act(); }
});

// --------------------------------------------------------------------------- live
// Two players: the model (the visitor's endpoint if set, else the Space's own) and the scripted teacher.
// The visitor's endpoint: its address and model name are remembered in this browser; the key is kept in
// memory only, sent with each model turn and never stored by the server.
const endpoint = { base_url: storage.get("abc-endpoint-url") || "", model: storage.get("abc-endpoint-model") || "", api_key: "" };
function ownEndpoint() {
  return endpoint.base_url.trim() && endpoint.model.trim() ? { base_url: endpoint.base_url.trim(), model: endpoint.model.trim(), api_key: endpoint.api_key } : null;
}
for (const input of $("endpoint").querySelectorAll(".field")) input.value = endpoint[input.dataset.field];
$("endpoint").oninput = (e) => {
  const field = e.target.dataset.field;
  endpoint[field] = e.target.value;
  state.error = null; say();
  if (field === "base_url") storage.set("abc-endpoint-url", endpoint.base_url);
  if (field === "model") storage.set("abc-endpoint-model", endpoint.model);
};
const spaceModel = () => state.config.model?.state || "off";  // "off", "cold" (not answering: starting) or "ready"
const modelReady = () => Boolean(ownEndpoint()) || spaceModel() !== "off";
let player = "teacher";  // who plays: "model" or "teacher"
$("player").onclick = (e) => {
  const option = e.target.closest("[data-value]");
  if (option) { player = option.dataset.value; state.error = null; say(); }
};

// What will answer when the model plays, said above the endpoint's fields: [tone, text].
function modelNote() {
  const url = endpoint.base_url.trim(), name = endpoint.model.trim();
  if (url && name) return ["ok", `Run asks your server: ${name} at ${url.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}.`];
  if (url || name) return ["warn", "Your server needs both its base URL and its model name."];
  return {
    ready: ["ok", "This Space's model is ready. To use your own server instead, enter it here:"],
    cold: ["wait", "This Space's model is starting: it sleeps when idle and takes a few minutes to wake. Run waits for it. Or enter your own server:"],
    off: ["", "This Space has no model running right now. Enter your own server, or let the teacher play:"],
  }[spaceModel()];
}

// While the Space's model is starting, ask again every few seconds, so the note and Run follow it.
async function refreshModel() {
  const config = await loadConfig();
  if (config.model) { state.config.model = config.model; say(); }
}
setInterval(() => { if (state.mode === "live" && !state.phase && !ownEndpoint() && spaceModel() === "cold") refreshModel(); }, 10000);

// Run with the Space's model while it starts: wait until it answers, at most ten minutes. False when it did
// not, or when the visitor stopped meanwhile.
async function modelStarted(mineStill) {
  const t0 = performance.now(), waited = () => Math.floor((performance.now() - t0) / 1000);
  while (spaceModel() === "cold" && waited() < 600) {
    state.phase = `Model starting · ${Math.floor(waited() / 60)}:${String(waited() % 60).padStart(2, "0")}`;
    say();
    await new Promise((ok) => setTimeout(ok, 5000));
    if (!mineStill()) return false;
    await refreshModel();
  }
  if (spaceModel() === "ready") return true;
  Object.assign(state, { phase: "", error: ["Model did not start", state.config.model?.detail || ""] });
  say();
  return false;
}

async function openLive() {
  if (state.mode === "live") return;
  clear();
  Object.assign(state, { mode: "live", phase: "", error: null });
  menu.current = "live";
  shell.update();
  $("picker").hidden = true; $("live").hidden = false; $("replay-row").hidden = true;
  history.replaceState(null, "", link({ live: "" }));
  player = modelReady() ? "model" : "teacher";
  say();
  refreshModel();
  if (!$("task").options.length) {
    const { tasks } = await api("./api/tasks", null, "GET").catch(() => ({ tasks: [] }));
    $("task").innerHTML = tasks.map((t) => `<option>${esc(t.name)}</option>`).join("");
  }
}

// Each Run, Stop and Reset outdates the episode that was running.
let episode = 0;
async function leaveLive() {
  episode += 1;
  await client.end();
}

// Start a session and play turns one after another until the episode is done, the cap, an error or Stop.
async function run() {
  const mine = ++episode, kind = player;
  const mineStill = () => mine === episode;
  if (kind === "model" && !modelReady()) { state.error = ["No model endpoint", "Enter your server's base URL and model name, or let the teacher play"]; say(); return; }
  clear();
  state.error = null;
  column.set([], true);  // "working", until the first turn
  if (kind === "model" && !ownEndpoint() && !(await modelStarted(mineStill))) { if (mineStill()) column.set([], false); return; }
  Object.assign(state, { phase: "Starting the simulator", error: null });
  say();
  try {
    const view = await client.start({ task: $("task").value, seed: Math.floor(Math.random() * 1e6), perturbation: "mild" }, () => {});
    if (!mineStill()) return;
    show(view, view.timeline.n - 1);
    const pace = 1000 * (state.config.limits?.min_cell_interval_s || 0) + 100;  // the server spaces the cells
    while (!client.done && state.ep.turns.length < MAX_TURNS) {
      state.phase = kind === "model" ? "Waiting for the model" : "Running";
      say(); showTurns();
      if (state.ep.turns.length) await new Promise((ok) => setTimeout(ok, pace));
      if (!mineStill()) return;
      const from = await client.step(kind, "", kind === "model" ? ownEndpoint() : null);
      if (from === null) return;  // the session ended meanwhile
      if (!mineStill()) { refresh(state.timeline.n - 1); return; }  // stopped: the turn still happened
      refresh(state.playing ? state.frame : from);  // the new turn's motion plays from where it starts
      play();
    }
  } catch (e) {
    if (!mineStill()) return;
    const model = kind === "model" && e.status === 503;
    state.error = [model ? (/No model endpoint/.test(e.message) ? "No model endpoint" : "Model failed") : "Error", e.message];
  } finally {
    if (mineStill()) { state.phase = ""; say(); if (state.ep) { shownKey = ""; showTurns(); } else column.set([], false); }
  }
}
function stop() {
  episode += 1;
  state.phase = "";
  say();
  if (state.ep) showTurns(); else column.set([], false);
}
$("live").onsubmit = (e) => { e.preventDefault(); if (state.phase) stop(); else run(); };

// Reset: a replay goes back to its start; live ends the session and clears the turns.
$("reset").onclick = async () => {
  if (state.mode === "replay") { pause(); seek(0); return; }
  await leaveLive();
  clear();
  Object.assign(state, { phase: "", error: null });
  say();
};

// --------------------------------------------------------------------------- start
// ?r=<episode id> opens an episode (default: the first), ?live the live simulator, ?t=<seconds> seeks.
async function start() {
  Object.assign(state, { phase: "Loading" });
  say();
  const index = new Recordings({}).index().catch((e) => { state.error = ["No episodes", e.message]; return []; });
  state.config = await loadConfig();  // the index downloads meanwhile
  menu.live = Boolean(state.config.live);
  shell.update();
  state.index = await index;
  state.phase = "";
  const wanted = state.index.find((e) => e.id === params.get("r")) || state.index[0];
  if (params.has("live") && menu.live) await openLive();
  else if (wanted) await open(wanted.id, Number(params.get("t")) || 0);
  else say();
}

window.__abc = { state, seek, open };  // for browser tests
start();
