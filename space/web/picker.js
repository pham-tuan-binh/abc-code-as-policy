// The replay's episode picker: a control that shows the episode on screen (which of how many, its title, and
// who wrote its replies, coloured by how it ended) and opens the list of all of them. Keys: Enter, space or an arrow opens
// it; in the list the arrows, Home and End move, Enter or space picks, Esc or Tab closes.
import { esc } from "./text.js";

// Who wrote an episode's replies, short, coloured by how it ended.
function who(e) {
  const name = e.origin === "teacher" ? "teacher" : e.label.split("-")[0];
  const full = `${e.origin === "teacher" ? "scripted teacher" : `model ${e.label}`}, ${e.success ? "succeeded" : "failed"}`;
  return `<span class="label ${e.success ? "ok" : "bad"}" title="${esc(full)}">${esc(name)}</span>`;
}
const row = (e) => `<span class="t" title="${esc(e.title)}">${esc(e.title)}</span>${who(e)}`;

export class Picker {
  // el: an empty box in the panel's top row; onPick(id) when the visitor picks another episode.
  constructor(el, onPick) {
    el.innerHTML = `<button class="field" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="Episode"></button>
      <ul class="options" role="listbox" tabindex="-1" aria-label="Episodes" hidden></ul>`;
    this.button = el.firstElementChild;
    this.list = el.lastElementChild;
    this.episodes = [];
    this.current = "";
    this.button.onclick = () => (this.open ? this.close() : this.show());
    this.button.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); this.show(); } };
    this.list.onclick = (e) => {
      const option = e.target.closest("[role=option]");
      if (option) this.pick(option.dataset.id, onPick);
    };
    this.list.onpointermove = (e) => {
      const option = e.target.closest("[role=option]");
      if (option) this.mark(option.dataset.id, false);
    };
    this.list.onkeydown = (e) => {
      const at = this.episodes.findIndex((ep) => ep.id === this.active), end = this.episodes.length - 1;
      const to = { ArrowDown: Math.min(at + 1, end), ArrowUp: Math.max(at - 1, 0), Home: 0, End: end }[e.key];
      if (to != null) { e.preventDefault(); this.mark(this.episodes[to].id, true); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.pick(this.active, onPick); }
      else if (e.key === "Escape") { e.preventDefault(); this.close(); }
      else if (e.key === "Tab") this.close();
    };
    document.addEventListener("pointerdown", (e) => { if (this.open && !el.contains(e.target)) this.close(false); });
  }

  get open() { return !this.list.hidden; }

  // The episodes to pick from and the one on screen.
  set(episodes, current) {
    this.episodes = episodes;
    this.current = current;
    const episode = episodes.find((e) => e.id === current);
    const count = episode ? `<span class="label n" title="Episode ${episodes.indexOf(episode) + 1} of ${episodes.length}: click for the list">${episodes.indexOf(episode) + 1} / ${episodes.length}</span>` : "";
    this.button.innerHTML = `${count}${episode ? row(episode) : ""}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>`;
    this.list.innerHTML = episodes.map((e) => `<li role="option" id="option-${esc(e.id)}" data-id="${esc(e.id)}" aria-selected="${e.id === current}">${row(e)}</li>`).join("");
  }

  // The option the keys act on.
  mark(id, scroll) {
    this.active = id;
    for (const option of this.list.children) option.classList.toggle("active", option.dataset.id === id);
    this.list.setAttribute("aria-activedescendant", `option-${id}`);
    if (scroll) this.list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }

  show() {
    this.list.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.mark(this.current, true);
    this.list.focus();
  }

  close(refocus = true) {
    if (!this.open) return;
    this.list.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    if (refocus) this.button.focus();
  }

  pick(id, onPick) {
    this.close();
    if (id !== this.current) onPick(id);
  }
}
