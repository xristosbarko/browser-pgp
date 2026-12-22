import { $, el, reveal, setMsg } from "../lib/dom.js";
import { UserError } from "../lib/errors.js";
import { ARMOR_TYPE, download } from "../lib/files.js";
import { keyLabel, prettyFpr } from "../lib/format.js";
import { encryptMessage } from "../crypto/messages.js";
import * as keyring from "../state/keyring.js";
import { composer } from "../ui/composer.js";
import { onSubmit } from "../ui/form.js";
import { seal } from "../ui/seal.js";

const MAX_SHOWN = 500_000; // rendering many megabytes of armor would freeze the page

let source, result = null;

const chosen = () => [...document.querySelectorAll("#enc-rcpts :checked")].map(i => i.value);

function clearResult() {
  result = null;
  $("enc-out").value = "";
  $("enc-result").hidden = true;
  $("enc-placeholder").hidden = false;
  setMsg("enc-msg", "");
}

function showResult({ armor, name }) {
  const tooLong = armor.length > MAX_SHOWN;
  $("enc-out").value = tooLong ? "This file is too large to show here. Use the downloaded .asc file." : armor;
  document.querySelector("[data-copy=enc-out]").hidden = tooLong;
  $("enc-placeholder").hidden = true;
  result = { armor, name };
  reveal("enc-result");
}

const saveResult = () => result && download(result.name, result.armor, ARMOR_TYPE);

function recipientOption(k, checked) {
  return el("label", { className: "pick" },
    el("input", { type: "checkbox", value: k.fpr, checked, onchange: clearResult }),
    seal(k.fpr),
    el("span", { className: "who" },
      el("strong", { textContent: k.mine ? `${k.name} (me)` : k.name }),
      el("span", { textContent: k.email || prettyFpr(k.fpr).slice(-19) })));
}

function renderRecipients(records) {
  const selected = new Set(chosen());
  const usable = records.filter(k => k.canEncrypt);
  $("enc-empty").hidden = usable.length > 0;
  $("enc-form").hidden = !usable.length;
  $("enc-rcpts").replaceChildren(...usable.map(k => recipientOption(k, selected.has(k.fpr))));
}

function renderSigners(records) {
  const signers = records.filter(k => k.mine && k.usable);
  const selected = $("enc-signer").value;
  $("enc-signer").replaceChildren(...signers.map(k => el("option", { value: k.fpr, textContent: keyLabel(k), selected: k.fpr === selected })));
  $("enc-sign-area").hidden = !signers.length;
  if (!signers.length) $("enc-sign").checked = false;
  toggleSigning();
}

function toggleSigning() {
  $("enc-sign-fields").hidden = !$("enc-sign").checked;
  clearResult();
}

async function encrypt() {
  clearResult();
  const recipients = chosen().map(keyring.find), input = source.read(), { file, text } = input;
  if (!recipients.length) throw new UserError("Choose at least one person who can open it.");
  if (!file && !text) throw new UserError("Write a message or choose a file first.");
  const signer = $("enc-sign").checked ? keyring.find($("enc-signer").value) : undefined;
  const armor = await encryptMessage({ file, text, recipients, signer, passphrase: $("enc-pass").value });
  if (!source.matches(input)) return; // edited while we were working
  $("enc-pass").value = "";
  showResult({ armor, name: file ? `${file.name}.asc` : "message.asc" });
  if (file) {
    saveResult();
    setMsg("enc-msg", `Encrypted. ${result.name} was downloaded.`, "ok");
  }
}

export function initEncrypt() {
  source = composer("enc-composer", { onChange: clearResult, onError: text => setMsg("enc-msg", text, "err") });
  $("enc-sign").addEventListener("change", toggleSigning);
  $("enc-signer").addEventListener("change", clearResult);
  $("enc-download").addEventListener("click", saveResult);
  onSubmit("enc-form", { msgId: "enc-msg", busy: "Encrypting…", action: encrypt });
  keyring.subscribe(records => { renderRecipients(records); renderSigners(records); });
}
