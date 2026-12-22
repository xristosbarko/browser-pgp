import { el } from "./dom.js";

export const ARMOR_TYPE = "text/plain";

export function download(filename, data, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  el("a", { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function pickFile(onPick) {
  const input = el("input", { type: "file" });
  input.onchange = () => input.files.length && onPick(input.files[0]);
  input.click();
}
