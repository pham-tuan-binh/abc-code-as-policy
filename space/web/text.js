// Text as HTML: escaping, Python highlighted just enough to read, and the model's Markdown (the parts it uses:
// code blocks, inline code, bold, lists).
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const KEYWORDS = new Set(
  "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield".split(" "),
);
const TOKEN = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?(?:e-?\d+)?\b)|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)/g;

// Python source as HTML. A token that spans lines is closed and opened again at each line end, so the result
// can be cut into lines (codeLines).
export function code(source) {
  let out = "", last = 0;
  for (const m of source.matchAll(TOKEN)) {
    out += esc(source.slice(last, m.index));
    const [text, com, str, num, fn, word] = m;
    const cls = com ? "tok-com" : str ? "tok-str" : num ? "tok-num" : fn && !KEYWORDS.has(fn) ? "tok-fn" : KEYWORDS.has(fn ?? word ?? "") ? "tok-kw" : "";
    out += cls ? text.split("\n").map((part) => `<span class="${cls}">${esc(part)}</span>`).join("\n") : esc(text);
    last = m.index + text.length;
  }
  return out + esc(source.slice(last));
}
export const codeLines = (source) => code(source).split("\n");

export function markdown(text) {
  const blocks = text.split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  let out = "";
  for (let i = 0; i < blocks.length; i += 3) {
    if (blocks[i]) out += prose(blocks[i]);
    if (i + 2 < blocks.length) out += `<pre>${code(blocks[i + 2].replace(/\n$/, ""))}</pre>`;
  }
  return out;
}

const LIST_ITEM = /^\s*([-*]|\d+\.)\s/;

// Paragraphs split on blank lines; inside one, each run of list lines becomes a list and the rest stays text.
function prose(text) {
  let out = "";
  for (const paragraph of text.trim().split(/\n{2,}/)) {
    const runs = [];
    for (const line of paragraph.split("\n")) {
      const list = LIST_ITEM.test(line);
      if (runs.at(-1)?.list === list) runs.at(-1).lines.push(line);
      else runs.push({ list, lines: [line] });
    }
    for (const run of runs) {
      out += run.list
        ? `<ul>${run.lines.map((l) => `<li>${inline(l.replace(LIST_ITEM, ""))}</li>`).join("")}</ul>`
        : `<p>${run.lines.map(inline).join("<br>")}</p>`;
    }
  }
  return out;
}

function inline(text) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((s) =>
    s.startsWith("`") && s.endsWith("`") && s.length > 1 ? `<code>${esc(s.slice(1, -1))}</code>`
    : s.startsWith("**") && s.endsWith("**") && s.length > 3 ? `<strong>${esc(s.slice(2, -2))}</strong>`
    : esc(s)).join("");
}
