export const $ = id => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

/** kind: "" (neutral), "ok" or "err" */
export function setMsg(id, text, kind = "") {
  $(id).textContent = text;
  $(id).className = `msg ${kind}`;
}

/** Show an element and replay its entrance animation. */
export function reveal(id) {
  const node = $(id);
  node.hidden = false;
  node.classList.remove("reveal");
  void node.offsetWidth; // forces a reflow, which restarts the animation
  node.classList.add("reveal");
}
