import { $, setMsg } from "../lib/dom.js";
import { UserError } from "../lib/errors.js";
import { ARMOR_TYPE, download } from "../lib/files.js";
import { keyFileBase } from "../lib/format.js";
import { checkNewPassphrase, generateKey } from "../crypto/keys.js";
import * as keyring from "../state/keyring.js";
import { setupDialog } from "../ui/dialog.js";
import { onSubmit } from "../ui/form.js";
import { showOnKeys } from "../router.js";

async function create(dialog) {
  const name = $("gen-name").value.trim(), email = $("gen-email").value.trim(), passphrase = $("gen-pass").value;
  if (!name) throw new UserError("Enter your name.");
  checkNewPassphrase(passphrase, $("gen-pass2").value);
  const [record] = await keyring.add([await generateKey({ name, email, passphrase })]);
  const filename = `${keyFileBase(record)}-private.asc`;
  download(filename, record.key.armor(), ARMOR_TYPE);
  dialog.close();
  showOnKeys(`Key created. Keep the downloaded ${filename} file safe, and send people your public key.`, "ok");
}

export function initGenerate() {
  const dialog = setupDialog("gen", { onOpen: () => setMsg("gen-msg", "") });
  onSubmit("gen-form", { msgId: "gen-msg", busy: "Creating…", action: () => create(dialog) });
}
