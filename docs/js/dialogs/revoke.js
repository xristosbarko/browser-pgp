import { $, setMsg } from "../lib/dom.js";
import { ARMOR_TYPE, download } from "../lib/files.js";
import { keyFileBase, keyLabel } from "../lib/format.js";
import { revokeKey } from "../crypto/keys.js";
import * as keyring from "../state/keyring.js";
import { setupDialog } from "../ui/dialog.js";
import { onSubmit } from "../ui/form.js";
import { showOnKeys } from "../router.js";

/** Returns a function that asks for the passphrase and revokes a key record, or only saves the file that can. */
export function initRevoke() {
  let target;
  const dialog = setupDialog("revoke", { onOpen: () => setMsg("revoke-msg", "") });
  onSubmit("revoke-form", {
    msgId: "revoke-msg", busy: "Working…",
    async action() {
      const record = target, later = $("revoke-later").checked;
      const revoked = await revokeKey(record.key, $("revoke-pass").value, $("revoke-reason").value);
      if (!later) await keyring.add([revoked]);
      const filename = `${keyFileBase(record)}-revoked.asc`;
      download(filename, revoked.armor(), ARMOR_TYPE);
      dialog.close();
      showOnKeys(later
        ? `Saved ${filename}. Your key still works. Keep the file private: anyone who has it can revoke your key. To use it, import it here or with GnuPG, and send it to people.`
        : `Revoked ${keyLabel(record)}. Send people the downloaded ${filename} file so they stop using this key.`, "ok");
    },
  });
  return record => {
    target = record;
    $("revoke-text").textContent = `This tells people to stop using the key of ${keyLabel(record)}. It cannot be undone. You can still open messages already encrypted for it.`;
    dialog.open();
  };
}
