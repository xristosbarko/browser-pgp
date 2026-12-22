import { $ } from "./dom.js";

/** Copy text and confirm it on the button that was pressed. */
export async function copy(button, text) {
  const label = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
  }
  setTimeout(() => { button.textContent = label; }, 1600);
}

/** <button data-copy="field-id"> copies that field's value. */
export function bindCopyButtons() {
  for (const b of document.querySelectorAll("[data-copy]")) b.addEventListener("click", () => copy(b, $(b.dataset.copy).value));
}
