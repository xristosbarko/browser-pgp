import { $, reveal, setMsg } from "../lib/dom.js";
import { download } from "../lib/files.js";
import { keyLabel } from "../lib/format.js";
import { pgpInput } from "../crypto/input.js";
import { decryptMessage, findOpeners, isSignedText, parseMessage, verifyMessage } from "../crypto/messages.js";
import * as keyring from "../state/keyring.js";
import { composer } from "../ui/composer.js";
import { onSubmit } from "../ui/form.js";

const PGP_EXTENSION = /\.(asc|gpg|pgp)$/i;

let source, result = null, latestHint = 0;

function clearResult() {
  result = null;
  $("dec-out").value = "";
  $("dec-result").hidden = true;
  $("dec-placeholder").hidden = false;
  setMsg("dec-msg", "");
}

/** Say which passphrase is needed, as soon as a message is pasted or dropped. */
async function updateHint() {
  const turn = ++latestHint, input = source.read();
  let hint = "";
  if (input.file || input.text.trim()) {
    try {
      const message = await parseMessage(await pgpInput(input));
      const { password, keys } = isSignedText(message) ? {} : findOpeners(message, keyring.all());
      hint = !keys ? "This message is signed, not encrypted. No passphrase is needed."
        : password ? "This message is locked with a password instead of a key. Enter that password."
        : keys.length ? `Enter the passphrase for ${keys.map(keyLabel).join(" or ")}.`
        : "None of your keys can open this message.";
    } catch { /* reported on submit */ }
  }
  if (turn === latestHint) $("dec-hint").textContent = hint;
}

const asText = data => {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(data); } catch { return null; }
};

/** The original name travels inside the message. Without one, go by the encrypted file's name. */
const outputName = (original, file) => original ? original
  : !file ? "decrypted.bin"
  : PGP_EXTENSION.test(file.name) ? file.name.replace(PGP_EXTENSION, "") : `${file.name}.out`;

function showResult({ data, filename, signature }, file) {
  const text = file ? null : asText(data); // pasted messages can hold binary data too
  result = { data, name: outputName(filename, file) };
  $("dec-text").hidden = text === null;
  $("dec-file").hidden = text !== null;
  $("dec-out").value = text ?? "";
  $("dec-file-name").textContent = result.name;
  $("dec-sig").textContent = signature.text;
  $("dec-sig").className = `sig ${signature.kind}`;
  $("dec-placeholder").hidden = true;
  reveal("dec-result");
}

async function decrypt() {
  clearResult();
  const input = source.read(), passphrase = $("dec-pass").value;
  const message = await parseMessage(await pgpInput(input));
  const signedText = isSignedText(message);
  const opened = signedText ? await verifyMessage(message, keyring.all()) : await decryptMessage(message, keyring.all(), passphrase);
  if (!source.matches(input)) return; // edited while we were working
  $("dec-pass").value = "";
  showResult(opened, signedText ? null : input.file);
}

export function initDecrypt() {
  source = composer("dec-composer", {
    onChange() { clearResult(); updateHint(); },
    onError: text => setMsg("dec-msg", text, "err"),
  });
  $("dec-download").addEventListener("click", () => result && download(result.name, result.data));
  onSubmit("dec-form", { msgId: "dec-msg", busy: "Working…", action: decrypt });
  keyring.subscribe(updateHint);
}
