import { $, setMsg } from "../lib/dom.js";
import { ARMOR_TYPE, download } from "../lib/files.js";
import { keyFileBase, keyLabel } from "../lib/format.js";
import { renewKey } from "../crypto/keys.js";
import * as keyring from "../state/keyring.js";
import { setupDialog } from "../ui/dialog.js";
import { onSubmit } from "../ui/form.js";
import { showOnKeys } from "../router.js";

/** Returns a function that asks for the passphrase and renews a key record. */
export function initRenew() {
  let target;
  const dialog = setupDialog("renew", { onOpen: () => setMsg("renew-msg", "") });
  onSubmit("renew-form", {
    msgId: "renew-msg", busy: "Renewing…",
    async action() {
      const [record] = await keyring.add([await renewKey(target.key, $("renew-pass").value)]);
      const filename = `${keyFileBase(record)}-private.asc`;
      download(filename, record.key.armor(), ARMOR_TYPE);
      dialog.close();
      showOnKeys(`Key renewed. ${record.expiry}. Keep the new ${filename} backup, and send people your public key again.`, "ok");
    },
  });
  return record => {
    target = record;
    $("renew-text").textContent = `${keyLabel(record)} will be valid for 2 years from today. The key and its passphrase stay the same.`;
    dialog.open();
  };
}
