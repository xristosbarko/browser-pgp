import { $, setMsg } from "../lib/dom.js";
import { explain } from "../lib/errors.js";

/** Run action on submit, with the button busy meanwhile and any error shown in msgId. */
export function onSubmit(formId, { msgId, busy, action }) {
  const form = $(formId), button = form.querySelector("[type=submit]");
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busy;
    setMsg(msgId, "");
    try {
      await action();
    } catch (error) {
      setMsg(msgId, explain(error), "err");
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
}
