import { $, setMsg } from "../lib/dom.js";
import { keyLabel } from "../lib/format.js";
import { pgpInput } from "../crypto/input.js";
import { checkNewPassphrase, isUnprotected, parseKeys, protectKey } from "../crypto/keys.js";
import * as keyring from "../state/keyring.js";
import { composer } from "../ui/composer.js";
import { setupDialog } from "../ui/dialog.js";
import { onSubmit } from "../ui/form.js";
import { showOnKeys } from "../router.js";

async function importKeys(dialog, source) {
  let found = await parseKeys(await pgpInput(source.read()));
  if (found.some(isUnprotected)) {
    if ($("imp-protect").hidden) { // ask for a passphrase first; the next submit continues
      $("imp-protect").hidden = false;
      $("imp-pass").focus();
      return;
    }
    const passphrase = $("imp-pass").value;
    checkNewPassphrase(passphrase, $("imp-pass2").value);
    found = await Promise.all(found.map(key => isUnprotected(key) ? protectKey(key, passphrase) : key));
  }
  const names = (await keyring.add(found)).map(keyLabel).join(", ");
  const reminder = found.some(key => !key.isPrivate()) ? " Check the fingerprint with its owner before you rely on it." : "";
  dialog.close();
  showOnKeys(`Imported ${names}.${reminder}`, "ok");
}

export function initImport() {
  const source = composer("imp-composer", {
    onChange() { $("imp-protect").hidden = true; setMsg("imp-msg", ""); },
    onError: text => setMsg("imp-msg", text, "err"),
  });
  const dialog = setupDialog("import", { onOpen: () => setMsg("imp-msg", ""), onClose: source.clear });
  onSubmit("imp-form", { msgId: "imp-msg", busy: "Importing…", action: () => importKeys(dialog, source) });
}
