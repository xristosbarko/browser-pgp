import { openpgp } from "./engine.js";
import { unlockKey } from "./keys.js";
import { UserError, explain } from "../lib/errors.js";
import { keyLabel, safeFilename } from "../lib/format.js";

/** Encrypt text or a File for key records, optionally signing. Returns armored text. */
export async function encryptMessage({ text, file, recipients, signer, passphrase }) {
  const signingKeys = signer && await unlockKey(signer.key, passphrase);
  const pgp = await openpgp();
  const message = await pgp.createMessage(file
    ? { binary: new Uint8Array(await file.arrayBuffer()), filename: file.name }
    : { text });
  return pgp.encrypt({ message, encryptionKeys: recipients.map(r => r.key.toPublic()), signingKeys });
}

const SIGNED_TEXT = /^-----BEGIN PGP SIGNED MESSAGE-----/m;

/** Read a message, which may be encrypted or readable text with a signature. */
export async function parseMessage({ armored, binary }) {
  if (!armored && !binary) throw new UserError("Paste a message or choose a file first.");
  if (SIGNED_TEXT.test(armored)) return (await openpgp()).readCleartextMessage({ cleartextMessage: armored });
  if (/BEGIN PGP (PUBLIC|PRIVATE) KEY/.test(armored)) throw new UserError("This is a key, not a message. Import it on the Keys page.");
  const { readMessage } = await openpgp();
  return readMessage(binary ? { binaryMessage: binary } : { armoredMessage: armored });
}

/** Is this readable text with a signature, so that nothing needs decrypting? */
export const isSignedText = message => !message.getEncryptionKeyIDs;

/** Like decryptMessage, for signed text. Returns only the signed part: anything pasted around it is not covered. */
export async function verifyMessage(message, records) {
  const { data, signatures } = await (await openpgp()).verify({ message, verificationKeys: records.map(k => k.key.toPublic()) });
  return { data: new TextEncoder().encode(data), filename: "", signature: await checkSignatures(signatures, records) };
}

/** Which of my keys can open this message? No key IDs means it is locked with a password only. */
export function findOpeners(message, records) {
  const ids = message.getEncryptionKeyIDs();
  const mine = records.filter(k => k.mine);
  const hidden = ids.some(id => id.isWildcard());
  return {
    password: !ids.length,
    keys: hidden ? mine : mine.filter(k => ids.some(id => k.key.getKeys(id).length)),
  };
}

/** Returns { data, filename, signature: { text, kind } }. The filename is the sender's, or "" if none was sent. */
export async function decryptMessage(message, records, passphrase) {
  const secrets = await unlockFor(findOpeners(message, records), passphrase);
  const { data, filename, signatures } = await (await openpgp()).decrypt({
    message, format: "binary", verificationKeys: records.map(k => k.key.toPublic()), ...secrets,
  });
  return { data, filename: safeFilename(filename), signature: await checkSignatures(signatures, records) };
}

async function unlockFor(openers, passphrase) {
  if (openers.password) {
    if (!passphrase) throw new UserError("Enter the password for this message.");
    return { passwords: [passphrase] };
  }
  if (!openers.keys.length) throw new UserError("None of your keys can open this message. Import the private key it was encrypted for.");
  const tries = await Promise.allSettled(openers.keys.map(k => unlockKey(k.key, passphrase)));
  const decryptionKeys = tries.filter(t => t.status === "fulfilled").map(t => t.value);
  if (!decryptionKeys.length) throw tries[0].reason;
  return { decryptionKeys };
}

async function checkSignatures(signatures, records) {
  if (!signatures.length) return { text: "Not signed, so the sender is not verified.", kind: "" };
  for (const { keyID, verified } of signatures) {
    const signer = records.find(k => k.key.getKeys(keyID).length);
    if (!signer) continue;
    try {
      await verified;
    } catch (error) {
      return { text: `The signature from ${keyLabel(signer)} could not be verified: ${explain(error)}`, kind: "err" };
    }
    const status = signer.problem && ` (key status now: ${signer.problem.toLowerCase()})`;
    return { text: `Valid signature from ${keyLabel(signer)}${status}.`, kind: signer.problem ? "" : "ok" };
  }
  return { text: "Signed, but you do not have the sender's public key, so it cannot be verified.", kind: "" };
}
