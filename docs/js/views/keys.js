import { $, el } from "../lib/dom.js";
import { copy } from "../lib/clipboard.js";
import { ARMOR_TYPE, download } from "../lib/files.js";
import { keyFileBase, prettyFpr } from "../lib/format.js";
import * as keyring from "../state/keyring.js";
import { seal } from "../ui/seal.js";

const button = (textContent, onclick) => el("button", { type: "button", textContent, onclick });

function keyItem(k, { askDelete, askRenew, askRevoke }) {
  const publicArmor = () => k.key.toPublic().armor();
  const renewElsewhere = k.mine && !k.usable && !k.revoked && !k.renewable;
  return el("li", {},
    seal(k.fpr),
    el("div", { className: "who" },
      el("strong", { textContent: k.name }),
      k.email && el("span", { textContent: k.email }),
      el("span", { textContent: renewElsewhere ? `${k.problem}. Renew it with GnuPG, then import it again.` : k.problem || k.expiry, className: k.problem ? "err" : "" }),
      el("span", { textContent: prettyFpr(k.fpr), className: "fpr", title: "Fingerprint" })),
    el("div", { className: "row" },
      button("Copy public key", e => copy(e.currentTarget, publicArmor())),
      button("Download public key", () => download(`${keyFileBase(k)}-public.asc`, publicArmor(), ARMOR_TYPE)),
      k.mine && button("Back up private key", () => download(`${keyFileBase(k)}-private.asc`, k.key.armor(), ARMOR_TYPE)),
      k.renewable && button("Renew", () => askRenew(k)),
      k.mine && !k.revoked && button("Revoke", () => askRevoke(k)),
      button("Delete", () => askDelete(k))));
}

export function initKeys(actions) {
  const fill = (id, list, none) => $(id).replaceChildren(...(list.length
    ? list.map(k => keyItem(k, actions))
    : [el("li", { className: "none", textContent: none })]));

  keyring.subscribe(records => {
    fill("keys-mine", records.filter(k => k.mine), "You have no key yet. Create one so people can send you encrypted messages.");
    fill("keys-other", records.filter(k => !k.mine), "No keys yet. Import someone's public key to encrypt for them.");
  });
}
