import { $ } from "../lib/dom.js";
import { pickFile } from "../lib/files.js";

const MAX_FILE = 200 * 1024 * 1024; // files are processed in memory
const DRAG_TIMEOUT = 500; // browsers repeat dragover at least this often while a file is held over the page

const composers = [];
let highlighted, dragTimer;

/** The composer a file dropped anywhere on the page should go to, if there is one on screen. */
function currentComposer() {
  const dialog = document.querySelector("dialog[open]");
  return composers.find(({ root }) => root.offsetParent && root.closest("dialog") === dialog);
}

function highlight(root) {
  if (root !== highlighted) highlighted?.classList.remove("over");
  highlighted = root;
  root?.classList.add("over");
}

const hasFiles = e => e.dataTransfer?.types.includes("Files"); // dragged text is left to the browser

/** Accept files dropped anywhere, so a near miss never makes the browser leave the page. */
export function acceptDrops() {
  document.addEventListener("dragover", e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const target = currentComposer();
    e.dataTransfer.dropEffect = target ? "copy" : "none";
    highlight(target?.root);
    // dragleave also fires between child elements, so notice the end of a drag by silence instead.
    clearTimeout(dragTimer);
    dragTimer = setTimeout(highlight, DRAG_TIMEOUT);
  });
  document.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    clearTimeout(dragTimer);
    highlight();
    currentComposer()?.drop(e.dataTransfer.files);
  });
}

/** A text box that also takes a file, dropped or picked. */
export function composer(id, { onChange, onError }) {
  const root = $(id);
  const text = root.querySelector("textarea");
  const chip = root.querySelector(".chip");
  const attach = root.querySelector(".attach");
  let file = null;

  function setFile(next) {
    if (next?.size > MAX_FILE) return onError("That file is over 200 MB, which is too large to process in the browser.");
    file = next;
    chip.hidden = !file;
    text.hidden = attach.hidden = !!file;
    chip.querySelector(".chip-name").textContent = file?.name ?? "";
    onChange();
  }

  composers.push({
    root,
    drop(files) {
      if (files.length > 1) onError("Add one file at a time.");
      else if (files.length) setFile(files[0]);
    },
  });
  attach.addEventListener("click", () => pickFile(setFile));
  chip.querySelector("button").addEventListener("click", () => { setFile(null); text.focus(); });
  text.addEventListener("input", onChange);

  return {
    /** The current content as { file, text }. */
    read: () => ({ file, text: text.value }),
    /** Is the content still what read() returned? */
    matches: snapshot => snapshot.file === file && snapshot.text === text.value,
    clear() { text.value = ""; setFile(null); },
  };
}
