// A drag handle laid over the gap between two panes, so it takes no space. Nothing shows until it is hovered
// or dragged: then a grip and the whole boundary light up. Double-click calls onReset, when given.
// onDrag gets the pointer's position in px from the parent's left (vertical) or top edge, and the parent's size.
export function splitter(parent, { vertical, onDrag, onDone, onReset }) {
  const el = document.createElement("div");
  el.className = `splitter ${vertical ? "v" : "h"}`;
  el.setAttribute("role", "separator");
  el.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
  el.title = onReset ? "Drag to resize; double-click to reset" : "Drag to resize";
  el.innerHTML = '<span class="rule"></span><span class="grip"></span>';
  let dragging = false;
  el.addEventListener("pointerdown", (e) => { dragging = true; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const box = parent.getBoundingClientRect();
    if (vertical) onDrag(e.clientX - box.left, box.width); else onDrag(e.clientY - box.top, box.height);
  });
  el.addEventListener("pointerup", () => { dragging = false; onDone(); });
  if (onReset) el.addEventListener("dblclick", onReset);
  parent.appendChild(el);
  // at: px from the parent's left (vertical) or top.
  return { place(at) { el.style[vertical ? "left" : "top"] = `${at}px`; } };
}
