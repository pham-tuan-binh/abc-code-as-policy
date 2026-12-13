// The header every page shares: the title, then the places a visitor can go, always in sight: the recorded
// episodes, the live simulator, the writeup and the advanced view. The one the visitor is at is marked.
const TITLE = "A chronicle of post-training robot-use VLM";
const NO_LIVE = "The live simulator needs the Space's server; this copy is static";
const TABS = [
  ["episodes", "Episodes", "Replay episodes that were recorded"],
  ["live", "Live", "Run an episode now in the simulator"],
  ["chronicle", "Writeup", "How the model was trained"],
  ["advanced", "Advanced", "Every signal of an episode, and your own cells"],
];

// A link to one of the pages; it keeps the ?data= override of where the recordings are.
const data = new URLSearchParams(location.search).get("data");
export function link(query, page = "index.html") {
  const search = `${new URLSearchParams({ ...(data ? { data } : {}), ...query })}`.replace(/=(?=&|$)/g, "");
  return `./${page}${search ? `?${search}` : ""}`;
}

// The header's markup. index.html carries the same, so the page has its shape before the scripts arrive.
// menu: { current: "live" | "episodes" | "chronicle" | "advanced", live: bool (the Space runs a simulator),
//   episode: the id of the episode on screen, if any }.
function markup(menu) {
  const episode = menu.episode ? { r: menu.episode } : {};
  const href = { episodes: link(episode), live: link({ live: "" }), chronicle: link({}, "writeup.html"), advanced: link(episode, "advanced.html") };
  const tab = ([id, name, title]) => (id === "live" && !menu.live
    ? `<span class="tab label" aria-disabled="true" title="${NO_LIVE}">${name}</span>`
    : `<a class="tab label${menu.current === id ? " current" : ""}" data-id="${id}" href="${href[id]}" title="${title}"${menu.current === id ? ' aria-current="page"' : ""}>${name}</a>`);
  return `<h1>${TITLE}</h1><nav class="tabs" aria-label="Views">${TABS.map(tab).join("")}</nav>`;
}

// header: the page's <header class="site">. `menu` also takes onLive() and onEpisodes(), which switch in place
// instead of loading the page. Call update() after `menu` changes.
export function mountShell(header, menu) {
  const update = () => { header.innerHTML = markup(menu); };
  header.addEventListener("click", (e) => {
    const a = e.target.closest("a.tab");
    const handler = a && { live: menu.onLive, episodes: menu.onEpisodes }[a.dataset.id];
    if (handler && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); handler(); }
  });
  update();
  return { update };
}
