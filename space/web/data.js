// What both views share and none of them draws: the recordings and their caches, the lookups over an episode's
// turns and timeline, and the client of a live session on the server.
import { Scene, GrowingTimeline, loadEngine, loadTimeline } from "./engine.js";

export const params = new URLSearchParams(location.search);
export const DATA = (params.get("data") || "./data").replace(/\/$/, "");
export const fmtBytes = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);
export const storage = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};

// The Space's server says whether it runs cells and where recorded frames live; a static copy has no API.
export async function loadConfig() {
  return fetch("./api/config").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
}

export async function api(path, body, method = "POST") {
  const res = await fetch(path, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.detail || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return data;
}

// The curated recordings: the index, and each recording's episode, scene and timeline, loaded once.
export class Recordings {
  constructor(config) {
    this.config = config;
    this.episodes = new Map(); this.scenes = new Map(); this.timelines = new Map();
  }

  async index() {
    const res = await fetch(`${DATA}/index.json`);
    if (!res.ok) throw new Error(`no recordings at ${DATA}/index.json (HTTP ${res.status})`);
    return (await res.json()).episodes;
  }

  has(id) { return this.episodes.has(id); }

  // Where a recording's frames are: the Hub when the server says so, else beside the recording.
  base(rec) { return this.config.data_url ? `${this.config.data_url}/${rec.path}` : `${DATA}/${rec.path}`; }

  // The episode alone: small, so a view can show its task and first frame while the rest loads.
  episode(rec) {
    if (!this.episodes.has(rec.id)) {
      const got = fetch(`${DATA}/${rec.path}/episode.json`).then((r) => {
        if (!r.ok) throw new Error(`episode.json: HTTP ${r.status}`);
        return r.json();
      });
      got.catch(() => this.episodes.delete(rec.id));  // a later try starts over
      this.episodes.set(rec.id, got);
    }
    return this.episodes.get(rec.id);
  }

  // progress(stage, fraction, detail); resolves to what a view shows. The engine, the scene's files and the
  // timeline download side by side; the stage names what is still on its way, and the fraction counts the
  // engine as much as the scene's files together (it is about half of what downloads).
  async load(rec, progress) {
    progress("Loading the episode", 0, "");
    const ep = await this.episode(rec);
    const parts = { done: 0, total: 0, bytes: 0, scene: false, engine: false, timeline: false };
    const report = () => {
      const files = parts.scene ? 1 : parts.total ? parts.done / parts.total : 0;
      const fraction = 0.05 + 0.95 * (0.45 * files + 0.45 * parts.engine + 0.1 * parts.timeline);
      if (!parts.scene) progress("Loading the scene", fraction, parts.total ? `${parts.done} of ${parts.total} files · ${fmtBytes(parts.bytes)}` : "");
      else if (!parts.engine) progress("Loading the engine", fraction, "");
      else progress("Loading the timeline", fraction, "");
    };
    const part = (promise, name) => promise.then((v) => { parts[name] = true; report(); return v; });
    const sceneUrl = `${DATA}/${ep.scene}`;
    if (!this.scenes.has(sceneUrl)) {
      const got = Scene.load(sceneUrl, `${DATA}/assets`, (p) => { Object.assign(parts, p); report(); });
      got.catch(() => this.scenes.delete(sceneUrl));
      this.scenes.set(sceneUrl, got);
    }
    const tlUrl = `${DATA}/${rec.path}/${ep.timeline.file}`;
    if (!this.timelines.has(tlUrl)) {
      const got = loadTimeline(tlUrl, ep.timeline.nq, () => {});
      got.catch(() => this.timelines.delete(tlUrl));
      this.timelines.set(tlUrl, got);
    }
    report();
    const [scene, timeline] = await Promise.all([
      part(this.scenes.get(sceneUrl), "scene"), part(this.timelines.get(tlUrl), "timeline"), part(loadEngine(), "engine"),
    ]);
    return { rec, ep, scene, timeline, base: this.base(rec) };
  }
}

// --------------------------------------------------------------------------- lookups over an episode
// Every recorded frame the model saw, with when it was taken and the turn that showed it to the model.
export function collectImages(ep) {
  const out = ep.reset_images.map((im) => ({ ...im, taken: 0, seenAt: 1 }));
  ep.turns.forEach((t) => t.images.forEach((im) => out.push({ ...im, taken: t.turn, seenAt: t.turn + 1 })));
  return out.filter((im) => im.time_s !== null && im.time_s !== undefined);
}

// The last frame at or before time t.
export function frameAt(times, t) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t + 1e-6) lo = mid; else hi = mid - 1; }
  return lo;
}

// inTurn: the turn whose cell runs at frame f (-1 between cells); turn: that turn or the last one before f.
export function turnAt(ep, f) {
  const inTurn = ep.turns.findIndex((t) => t.frames && f > t.frames[0] && f <= t.frames[1]);
  let turn = inTurn;
  if (turn < 0) ep.turns.forEach((t, i) => { if (t.frames && t.frames[0] < f) turn = i; });
  return { inTurn, turn };
}

// The running motion of a turn at frame f, and the cell line (0-based) that issued it, or -1.
export function runningMotion(t, f, running) {
  const motions = t.events.filter((e) => e.kind === "motion");
  const k = running ? motions.findIndex((e) => f >= e.start && f <= e.end) : -1;
  // The harness reports each motion's line; older recordings: the cell's own robot.* calls, when they match.
  const exact = t.motion_lines && t.motion_lines.length === motions.length;
  const lines = exact ? t.motion_lines.map((l) => (l ? l - 1 : -1)) : motionLines(t.cell, motions.length);
  return { motions, k, line: lines && k >= 0 ? lines[k] : -1 };
}

const MOTION_CALL = /\brobot\.(move|gripper|wait|home|move_joints)\s*\(/;
function motionLines(code, n) {
  const lines = code.split("\n");
  const calls = lines.map((l, i) => (MOTION_CALL.test(l) && !/^\s*#/.test(l) ? i : -1)).filter((i) => i >= 0);
  return calls.length === n && !/^\s*(for|while)\b/m.test(code) ? calls : null;
}

// --------------------------------------------------------------------------- live sessions
// A session on the server, seen as a recording that grows: start, then step("cell" | "teacher" | "model").
export class LiveClient {
  constructor() { this.session = null; this.by = []; this.done = false; }

  async start(body, progress) {
    await this.end();
    progress("Starting the simulator", 0.2, body.recording ? `running the ${body.turn - 1} recorded turn(s) before turn ${body.turn} again` : "building the scene");
    const s = await api("./api/sessions", body);
    const scene = await Scene.load(s.scene, s.assets, (p) => progress("Loading the scene", 0.4 + 0.5 * p.done / p.total, `${p.done} of ${p.total} files`));
    this.session = s;
    this.done = false;
    this.by = Array(s.prefix_turns).fill("recording");
    this.timeline = new GrowingTimeline(s.nq);
    this.ep = {
      origin: "live", label: "you", task: s.task, seed: s.seed, perturbation: s.perturbation, sdk_profile: s.sdk_profile,
      instruction: s.instruction, turns: [], series: null, outcome: { recorded: null, replayed: null },
      reset_images: s.reset_images, system: s.system,
    };
    this.rec = { id: "live", title: s.task, task: s.task, family: "", rung: "", origin: "live", label: "you",
      turns: 0, improvement: null, tags: [], verdicts: {}, bytes: { images: 0 }, story: "" };
    this.scene = scene;
    this.absorb(s.delta);
    return this.view();
  }

  view() {
    return { rec: this.rec, ep: this.ep, scene: this.scene, timeline: this.timeline, base: `./live/sessions/${this.session.id}` };
  }

  absorb(delta) {
    this.timeline.append(delta.times, delta.qpos);
    for (const t of delta.turns) this.ep.turns.push({ ...t, by: this.by[t.turn - 1] || "you" });
    this.ep.series = delta.series;
    if (delta.done) this.ep.outcome.replayed = delta.outcome;
    this.rec.turns = this.ep.turns.length;
    this.done = delta.done;
  }

  // kind: "cell" (code), "teacher" or "model"; returns the frame where the new turn starts (null when the
  // session ended meanwhile).
  // `endpoint` ({ base_url, model, api_key }) makes a "model" turn use the visitor's own endpoint.
  async step(kind, code, endpoint) {
    const turn = this.ep.turns.length + 1;
    this.by[turn - 1] = { cell: "you", teacher: "teacher", model: "model" }[kind];
    const start = this.timeline.n - 1, session = this.session;
    try {
      const delta = await api(`./api/sessions/${session.id}/${kind}`, kind === "cell" ? { code } : kind === "model" && endpoint ? endpoint : null);
      if (this.session !== session) return null;  // ended or replaced while the turn ran
      this.absorb(delta);
    } catch (e) {
      if (this.session !== session) return null;
      this.by.length = turn - 1;
      if (e.status === 404) this.session = null;
      throw e;
    }
    return start;
  }

  teacherCanPlay() { return Boolean(this.session) && !this.done && this.by.every((b) => b === "teacher"); }

  async end() {
    if (this.session) await api(`./api/sessions/${this.session.id}`, null, "DELETE").catch(() => {});
    this.session = null;
  }
}
