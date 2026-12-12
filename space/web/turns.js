// The episode as it happened, in turns: the task as a bubble, the start (what the model starts from), then one
// turn per reply: its name, the plan, and a card with the code and what came back. Turns are set apart by
// space. The column follows the newest turn and lets go when the visitor scrolls up.
//
// Items: {kind: "user", id, text} the task; {kind: "agent", id, text} a reply's plan (Markdown);
// {kind: "cell", id, n, code, running, status, text, done, images: [{src, tag}], line} the cell a turn ran:
// n is 0 for the start, `text` what the model read back, `done` the message when the cell called done(),
// `line` the code line (0-based) running now, or -1.
import { codeLines, esc, markdown } from "./text.js";

// What comes before the first reply (the task), the start, then one turn per reply with the cell it ran.
function turns(items) {
  const out = [{ key: "head", label: null, items: [] }];
  let n = 0;
  for (const item of items) {
    if (item.kind === "agent") out.push({ key: item.id, label: `turn ${++n}`, items: [] });
    else if (item.kind === "cell" && item.n === 0) out.push({ key: item.id, label: "start", items: [] });
    const turn = out.at(-1);
    turn.items.push(item);
    if (item.kind === "cell") turn.cell = item;
  }
  return out.filter((t) => t.items.length > 0);
}

const failed = (cell) => !cell.running && Boolean(cell.status) && cell.status !== "ok";

// The top of a turn: its name, and only what stands out about its cell: running, an error, or done.
function head(label, cell) {
  const tag = !cell ? null : cell.running ? ["running", "run"] : failed(cell) ? [cell.status, "bad"] : cell.done != null ? ["done", "ok"] : null;
  return `<div class="turn-head label"><span>${label}</span>${tag ? `<span class="tag ${tag[1]}">${esc(tag[0])}</span>` : ""}</div>`;
}

function entry(item) {
  if (item.kind === "user") return `<div class="task"><div>${esc(item.text)}</div></div>`;
  if (item.kind === "agent") return item.text.trim() ? `<div class="plan md">${markdown(item.text.trim())}</div>` : "";
  const code = item.code.replace(/\n$/, "");
  const back = [
    item.text ? `<pre class="out${failed(item) ? " bad" : ""}">${esc(item.text)}</pre>` : "",
    item.done != null ? `<p class="done">done${item.done ? `: ${esc(item.done)}` : ""}</p>` : "",
    item.images.length ? `<div class="frames">${item.images.map((im) => `<button type="button" class="frame" title="Enlarge"><img src="${esc(im.src)}" alt="${esc(im.tag)}"><span class="label">${esc(im.tag)}</span></button>`).join("")}</div>` : "",
  ].join("");
  return `<div class="cell">${code ? `<pre class="code">${codeLines(code).map((l) => `<span class="l">${l || " "}</span>`).join("")}</pre>` : ""}${
    !item.running && back ? `<div class="back">${back}</div>` : ""}</div>`;
}

// What a turn's HTML depends on, short.
const signature = (turn) => turn.items.map((i) => `${i.kind}:${i.running}:${i.status}:${i.done}:${(i.text || "").length}:${(i.code || "").length}:${i.images?.length}`).join("|");

export class Column {
  // el: an empty positioned box; it gets the scrolling content and the "latest" button.
  constructor(el) {
    el.innerHTML = '<div class="scroll"><div class="content"></div></div><button type="button" class="latest label" hidden>↓ latest</button>';
    this.scroll = el.querySelector(".scroll");
    this.content = el.querySelector(".content");
    this.latest = el.querySelector(".latest");
    this.working = Object.assign(document.createElement("p"), { className: "shimmer label", textContent: "Working" });
    this.working.setAttribute("role", "status");
    this.shown = new Map();  // turn key -> {el, sig}
    this.stuck = true;
    // The visitor's own scrolling decides whether the column follows; ours always lands at the bottom.
    this.scroll.addEventListener("scroll", () => {
      this.stuck = this.scroll.scrollHeight - this.scroll.scrollTop - this.scroll.clientHeight < 24;
      this.latest.hidden = this.stuck;
    });
    this.latest.onclick = () => { this.stuck = true; this.follow(); };
    new ResizeObserver(() => this.follow()).observe(this.content);
    this.content.addEventListener("click", (e) => {
      const frame = e.target.closest(".frame");
      if (frame) frame.title = frame.classList.toggle("open") ? "Shrink" : "Enlarge";
    });
  }

  follow() {
    if (this.stuck) this.scroll.scrollTop = this.scroll.scrollHeight;
    this.latest.hidden = this.stuck;
  }

  // Show these items; a turn is drawn again only when it changed. busy: waiting for a reply or a running cell.
  set(items, busy) {
    const list = turns(items), keys = new Set(list.map((t) => t.key));
    for (const [key, shown] of this.shown) if (!keys.has(key)) { shown.el.remove(); this.shown.delete(key); }
    let before = this.content.firstChild;
    for (const turn of list) {
      const sig = signature(turn);
      let shown = this.shown.get(turn.key);
      if (!shown) {
        shown = { el: document.createElement("section"), sig: null };
        shown.el.className = "turn";
        this.shown.set(turn.key, shown);
      }
      if (shown.sig !== sig) {
        shown.sig = sig; shown.line = -1;
        shown.el.innerHTML = (turn.label ? head(turn.label, turn.cell) : "") + turn.items.map(entry).join("");
      }
      if (shown.el !== before) this.content.insertBefore(shown.el, before);
      before = shown.el.nextSibling;
      // The running line follows the motion without drawing the turn again.
      const line = turn.cell?.running ? turn.cell.line : -1;
      if (shown.line !== line) {
        shown.el.querySelector(".l.run")?.classList.remove("run");
        const el = line >= 0 ? shown.el.querySelectorAll(".code .l")[line] : null;
        if (el) { el.classList.add("run"); if (this.stuck) el.scrollIntoView({ block: "nearest" }); }
        shown.line = line;
      }
    }
    if (busy) this.content.appendChild(this.working); else this.working.remove();
    this.follow();
  }
}
