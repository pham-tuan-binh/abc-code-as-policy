// One arm's joints over the 10 seconds before the playhead, measured, drawn on a canvas: a grid fainter than
// the lines, round axis values, the numbers in mono, each joint's name in its own colour as the legend.
export const COLORS = ["#5b9cf6", "#e8964e", "#b48cf2", "#46b97a", "#d6a13d", "#e0605a", "#d4d9de"];
const WINDOW_S = 10;

// A round grid step near `raw`: 1, 2 or 5 times a power of ten.
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const r = raw / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * p;
}

function formatTick(v, step) {
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return (Math.abs(v) < step / 1e6 ? 0 : v).toFixed(digits);
}

export class JointPlot {
  // tile: a box holding a <canvas> and a .legend element.
  constructor(tile) {
    this.canvas = tile.querySelector("canvas");
    this.legend = tile.querySelector(".legend");
    this.fields = [];
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  // fields: [{name, value(frame)}], the lines; a value may be undefined where there is none.
  setFields(fields) {
    this.fields = fields;
    this.legend.innerHTML = fields.map((f, i) => `<span style="color:${COLORS[i % COLORS.length]}">${f.name}</span>`).join("");
  }

  // timeline: {n, times} or null; frame: the playhead ("now").
  set(timeline, frame) {
    this.timeline = timeline; this.frame = frame;
    this.draw();
  }

  draw() {
    const el = this.canvas, dpr = window.devicePixelRatio || 1;
    const w = el.clientWidth, h = el.clientHeight;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const g = el.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const tl = this.timeline, fields = this.fields;
    const end = tl && tl.n ? tl.times[this.frame] : 0, start = end - WINDOW_S;
    let first = tl && tl.n ? this.frame : 0;
    while (first > 0 && tl.times[first - 1] >= start) first--;
    let lo = Infinity, hi = -Infinity;
    if (tl && tl.n) {
      for (let f = first; f <= this.frame; f++) {
        for (const { value } of fields) { const v = value(f); if (v !== undefined) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      }
    }
    if (!Number.isFinite(lo)) [lo, hi] = [-1, 1];  // no data yet: the grid alone
    const pad = Math.max((hi - lo) * 0.08, 0.05);
    lo -= pad; hi += pad;

    const left = 40, right = w - 8, top = 30, bottom = h - 20;  // room for the legend and the time labels
    const x = (t) => left + ((t - start) / WINDOW_S) * (right - left);
    const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    const px = (v) => Math.round(v) + 0.5;  // crisp 1px lines

    // Major lines at round values, fainter ones between.
    const step = niceStep((hi - lo) / Math.max(2, Math.floor((bottom - top) / 48)));
    g.font = '11px "JetBrains Mono Variable", ui-monospace, Menlo, monospace';
    g.lineWidth = 1;
    g.textBaseline = "middle";
    g.textAlign = "right";
    for (let v = Math.ceil(lo / (step / 2)) * (step / 2); v <= hi; v += step / 2) {
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      g.strokeStyle = major ? "#1a1a1a" : "#121212";
      g.beginPath(); g.moveTo(left, px(y(v))); g.lineTo(right, px(y(v))); g.stroke();
      if (major) { g.fillStyle = "#646363"; g.fillText(formatTick(v, step), left - 6, y(v)); }
    }
    // Seconds back from the playhead: a line every second, labelled every other.
    g.textBaseline = "top";
    for (let sec = 0; sec <= WINDOW_S; sec++) {
      const at = px(x(end - sec));
      g.strokeStyle = sec % 2 === 0 ? "#1a1a1a" : "#121212";
      g.beginPath(); g.moveTo(at, top); g.lineTo(at, bottom); g.stroke();
      if (sec % 2 === 0 && sec < WINDOW_S) {
        g.fillStyle = "#646363";
        g.textAlign = sec === 0 ? "right" : "center";  // "now" sits on the right edge
        g.fillText(sec === 0 ? "now" : `-${sec}s`, at, bottom + 5);
      }
    }
    if (!tl || !tl.n) return;
    g.lineWidth = 1.5;
    fields.forEach(({ value }, i) => {
      g.strokeStyle = COLORS[i % COLORS.length];
      g.beginPath();
      let started = false;
      for (let f = first; f <= this.frame; f++) {
        const v = value(f);
        if (v === undefined) continue;
        if (started) g.lineTo(x(tl.times[f]), y(v)); else g.moveTo(x(tl.times[f]), y(v));
        started = true;
      }
      g.stroke();
    });
  }
}
