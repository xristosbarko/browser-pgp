import { $, setMsg } from "../lib/dom.js";
import { keyLabel } from "../lib/format.js";
import * as keyring from "../state/keyring.js";
import { setupDialog } from "../ui/dialog.js";
import { onSubmit } from "../ui/form.js";

/** Returns a function that asks before deleting a key record. */
export function initDelete() {
  let target;
  const dialog = setupDialog("del");
  onSubmit("del-form", {
    msgId: "keys-msg", busy: "Deleting…",
    async action() {
      const record = target;
      dialog.close();
      await keyring.remove(record.fpr);
      setMsg("keys-msg", `Deleted ${keyLabel(record)}.`);
    },
  });
  return record => {
    target = record;
    $("del-text").textContent = record.mine
      ? `This removes the private key of ${keyLabel(record)} from this browser. Without a backup file, you will never be able to open messages encrypted for it.`
      : `This removes the public key of ${keyLabel(record)} from this browser. You can import it again later.`;
    dialog.open();
  };
}
