import { $ } from "../lib/dom.js";

/** Wire up #dlg-<name>: its Cancel button, any [data-open=<name>] buttons, and a reset on close. */
export function setupDialog(name, { onOpen, onClose } = {}) {
  const dialog = $(`dlg-${name}`);
  const clean = () => { dialog.querySelector("form").reset(); onClose?.(); };
  const open = () => { clean(); onOpen?.(); dialog.showModal(); };
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (!dialog.open) clean(); }); // the event arrives late, maybe after a reopen
  for (const b of document.querySelectorAll(`[data-open=${name}]`)) b.addEventListener("click", open);
  return { open, close: () => dialog.close() };
}
