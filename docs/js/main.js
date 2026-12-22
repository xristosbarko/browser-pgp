import { $ } from "./lib/dom.js";
import { bindCopyButtons } from "./lib/clipboard.js";
import { explain } from "./lib/errors.js";
import { openpgp } from "./crypto/engine.js";
import * as keyring from "./state/keyring.js";
import { initDelete } from "./dialogs/delete.js";
import { initGenerate } from "./dialogs/generate.js";
import { initImport } from "./dialogs/import.js";
import { initRenew } from "./dialogs/renew.js";
import { initRevoke } from "./dialogs/revoke.js";
import { acceptDrops } from "./ui/composer.js";
import { initDecrypt } from "./views/decrypt.js";
import { initEncrypt } from "./views/encrypt.js";
import { initKeys } from "./views/keys.js";
import { showOnKeys, startRouter } from "./router.js";

async function start() {
  initEncrypt();
  initDecrypt();
  initKeys({ askDelete: initDelete(), askRenew: initRenew(), askRevoke: initRevoke() });
  initGenerate();
  initImport();
  bindCopyButtons();
  acceptDrops();
  startRouter();
  try {
    await keyring.load();
  } catch (error) {
    $("enc-empty").hidden = false;
    showOnKeys(`Your saved keys could not be loaded. ${explain(error)}`, "err");
  }
  openpgp().catch(() => {}); // warm up; a failure is reported when it is needed
}

// GitHub Pages cannot send frame-ancestors, so refuse to run inside another site.
if (window.top === window.self) start();
else document.body.textContent = "Open this page directly, not inside another site.";
