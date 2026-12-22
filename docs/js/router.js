import { $, setMsg } from "./lib/dom.js";

const VIEWS = ["encrypt", "decrypt", "keys"];

function route() {
  const current = VIEWS.find(v => location.hash === `#${v}`) ?? VIEWS[0];
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== current;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === `#${current}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

/** Go to the Keys page and show a message there. */
export function showOnKeys(text, kind) {
  location.hash = "#keys";
  setMsg("keys-msg", text, kind);
}

export function startRouter() {
  window.addEventListener("hashchange", route);
  document.querySelector("nav").addEventListener("click", () => setMsg("keys-msg", ""));
  route();
}
