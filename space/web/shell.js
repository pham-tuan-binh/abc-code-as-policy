// The shell every page shares: the header (menu button, title) and the menu, a drawer under the header that
// only navigates: the live simulator, the episodes, the chronicle (the writeup) and the advanced view. Esc, a
// click outside, the button again or following an item closes it; focus stays inside it while it is open.
const TITLE = "A chronicle of post-training robot-use VLM";
const BARS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M0 3.5h16M0 8h16M0 12.5h16"/></svg>';
const CROSS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m2.5 2.5 11 11M13.5 2.5l-11 11"/></svg>';
const NO_LIVE = "The live simulator needs the Space's server; this copy is static";

// A link to one of the pages; it keeps the ?data= override of where the recordings are.
const data = new URLSearchParams(location.search).get("data");
export function link(query, page = "index.html") {
  const search = `${new URLSearchParams({ ...(data ? { data } : {}), ...query })}`.replace(/=(?=&|$)/g, "");
  return `./${page}${search ? `?${search}` : ""}`;
}

// header: the page's <header class="site">. `menu` says where the page is and may change before the drawer opens:
// { current: "live" | "episodes" | "chronicle" | "advanced", live: bool (the Space runs a simulator),
//   episode: the id of the episode on screen, if any, onLive(), onEpisodes() }; the two handlers switch in
// place instead of loading the page.
export function mountShell(header, menu) {
  header.innerHTML = `<button class="button square" id="menu-button" type="button" aria-label="Menu" aria-expanded="false" aria-controls="menu">${BARS}</button><h1>${TITLE}</h1>`;
  document.body.insertAdjacentHTML("beforeend", '<div class="scrim" id="scrim" hidden></div><nav class="drawer" id="menu" aria-label="Menu"></nav>');
  const button = header.querySelector("#menu-button"), drawer = document.getElementById("menu"), scrim = document.getElementById("scrim");

  function render() {
    const episode = menu.episode ? { r: menu.episode } : {};
    const item = (id, name, href) => `<a class="item${menu.current === id ? " current" : ""}" data-id="${id}" href="${href}"${menu.current === id ? ' aria-current="page"' : ""}>${name}</a>`;
    drawer.innerHTML = [
      menu.live ? item("live", "Live", link({ live: "" })) : `<span class="item" aria-disabled="true" title="${NO_LIVE}">Live</span>`,
      item("episodes", "Episodes", link(episode)),
      item("chronicle", "Chronicle", link({}, "writeup.html")),
      item("advanced", "Advanced", link(episode, "advanced.html")),
    ].join("");
  }

  function open() {
    render();
    drawer.classList.add("open"); scrim.hidden = false;
    button.innerHTML = CROSS; button.setAttribute("aria-expanded", "true");
    (drawer.querySelector(".item.current") || drawer.querySelector("a.item")).focus();
  }
  function close() {
    if (!drawer.classList.contains("open")) return;
    drawer.classList.remove("open"); scrim.hidden = true;
    button.innerHTML = BARS; button.setAttribute("aria-expanded", "false");
    button.focus();
  }

  button.onclick = () => (drawer.classList.contains("open") ? close() : open());
  scrim.onclick = close;
  drawer.addEventListener("click", (e) => {
    const a = e.target.closest("a.item");
    if (!a) return;
    const handler = { live: menu.onLive, episodes: menu.onEpisodes }[a.dataset.id];
    if (handler && !e.metaKey && !e.ctrlKey) { e.preventDefault(); handler(); }
    close();
  });
  document.addEventListener("keydown", (e) => {
    if (!drawer.classList.contains("open")) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key !== "Tab") return;
    const stops = [...drawer.querySelectorAll("a.item")];
    const first = stops[0], last = stops.at(-1);
    if (!drawer.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  return { close, get open() { return drawer.classList.contains("open"); } };
}
