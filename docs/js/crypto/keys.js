import { openpgp } from "./engine.js";
import { UserError } from "../lib/errors.js";
import { day } from "../lib/format.js";

const TWO_YEARS = 2 * 365 * 24 * 3600;
const MIN_PASSPHRASE = 10;
// The slowest passphrase hashing the format allows (65 MB per guess) that GnuPG can also read.
const STRONG_LOCK = { s2kIterationCountByte: 255 };
const CERTIFY_AND_SIGN = 1 | 2, ENCRYPT = 4 | 8; // key flags, RFC 9580 section 5.2.3.29
const KEY_BLOCK = /-----BEGIN PGP (PUBLIC|PRIVATE) KEY BLOCK-----[\s\S]*?-----END PGP \1 KEY BLOCK-----/g;

const newest = signatures => signatures.reduce((a, b) => b.created > a.created ? b : a);
const only = (flags, allowed) => !!flags?.[0] && !(flags[0] & ~allowed) && !flags.slice(1).some(Boolean);

/**
 * Renewing signs the whole key again. That is only safe for the usual layout: a main key that certifies and signs,
 * and one subkey that encrypts. Signing subkeys would stop verifying old signatures, and revoked parts could come back.
 */
function hasUsualLayout(key) {
  const users = key.users.filter(u => u.userID), [subkey] = key.subkeys;
  return key.keyPacket.version === 4 && key.subkeys.length === 1 && users.length > 0
    && key.getKeys().every(({ keyPacket }) => !keyPacket.isDummy())
    && !subkey.revocationSignatures.length && subkey.bindingSignatures.length > 0
    && only(newest(subkey.bindingSignatures).keyFlags, ENCRYPT)
    && users.every(u => !u.revocationSignatures.length && u.selfCertifications.length > 0
      && newest(u.selfCertifications).keyFlags?.[0] === CERTIFY_AND_SIGN);
}

/** Everything the interface needs to know about a key. */
export async function describe(key) {
  const [user, expires, canEncrypt, revoked] = await Promise.all([
    key.getPrimaryUser().then(p => p.user.userID, () => key.users.find(u => u.userID)?.userID),
    key.getExpirationTime().catch(() => null),
    key.getEncryptionKey().then(() => true, () => false),
    key.isRevoked().catch(() => false),
  ]);
  const dated = expires instanceof Date;
  const expired = dated && expires < new Date();
  const usable = !revoked && !expired;
  const extendable = !canEncrypt || (dated && expires <= Date.now() + TWO_YEARS * 1000);
  return {
    key,
    fpr: key.getFingerprint(),
    mine: key.isPrivate(),
    name: user?.name || user?.email || user?.userID || "Unnamed key",
    email: user?.name ? user.email : "",
    usable,
    revoked,
    renewable: key.isPrivate() && !revoked && extendable && hasUsualLayout(key),
    canEncrypt: usable && canEncrypt,
    problem: revoked ? "Revoked" : expired ? `Expired ${day(expires)}` : !canEncrypt ? "Cannot be used to encrypt" : "",
    expiry: dated ? `Expires ${day(expires)}` : "Does not expire",
  };
}

export async function readStoredKey(armoredKey) {
  return (await openpgp()).readKey({ armoredKey });
}

/** Read every key in the input, which may hold several armored blocks. */
export async function parseKeys({ armored, binary }) {
  if (!armored && !binary) throw new UserError("Paste a key or choose a key file first.");
  const blocks = binary ? [] : armored.match(KEY_BLOCK);
  if (!blocks) throw new UserError("No PGP key found. Include the BEGIN and END lines.");
  const { readKeys } = await openpgp();
  const found = binary
    ? await readKeys({ binaryKeys: binary })
    : (await Promise.all(blocks.map(armoredKeys => readKeys({ armoredKeys })))).flat();
  if (!found.length) throw new UserError("No PGP key found in this file.");
  return found;
}

/** Combine two copies of one key. A public copy never replaces a private one. */
export async function mergeKeys(old, key) {
  if (!old) return key;
  return old.isPrivate() || !key.isPrivate() ? old.update(key) : key.update(old);
}

export const isUnprotected = key =>
  key.isPrivate() && key.getKeys().some(({ keyPacket }) => !keyPacket.isDummy() && keyPacket.isDecrypted());

export function checkNewPassphrase(passphrase, repeated) {
  if ([...passphrase].length < MIN_PASSPHRASE) throw new UserError(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
  if (passphrase !== repeated) throw new UserError("The two passphrases do not match.");
}

export async function protectKey(privateKey, passphrase) {
  return (await openpgp()).encryptKey({ privateKey, passphrase, config: STRONG_LOCK });
}

export async function unlockKey(privateKey, passphrase) {
  if (!passphrase) throw new UserError("Enter the passphrase for your key.");
  return (await openpgp()).decryptKey({ privateKey, passphrase });
}

/** A v4 Curve25519 key, the kind GnuPG also creates by default. */
export async function generateKey({ name, email, passphrase }) {
  const { privateKey } = await (await openpgp()).generateKey({
    type: "ecc", userIDs: [{ name, email }], passphrase, keyExpirationTime: TWO_YEARS, format: "object", config: STRONG_LOCK,
  });
  return privateKey;
}

/** Make a key valid for 2 years from now. Returns the public part, to be merged with the stored key. */
export async function renewKey(key, passphrase) {
  const privateKey = await unlockKey(key, passphrase);
  const { user: primary } = await key.getPrimaryUser().catch(() => ({ user: key.users.find(u => u.userID) }));
  const users = [primary, ...key.users.filter(u => u !== primary && u.userID)];
  const age = Math.floor((Date.now() - key.getCreationTime()) / 1000); // expiry is counted from creation
  const ids = k => k.users.map(u => u.userID?.userID).sort().join("\n");
  try {
    const { publicKey } = await (await openpgp()).reformatKey({
      privateKey, format: "object", keyExpirationTime: age + TWO_YEARS,
      userIDs: users.map(({ userID: { name, email, comment } }) => ({ name, email, comment })),
    });
    if (ids(await mergeKeys(key, publicKey)) !== ids(key)) throw new Error("The names on the key changed.");
    return publicKey;
  } catch (error) {
    console.error(error);
    throw new UserError("This key could not be renewed here. Renew it with GnuPG, then import it again.");
  }
}

/** Returns the public key marked as revoked. Merging it with a stored copy revokes that copy. */
export async function revokeKey(key, passphrase, reason) {
  if (key.keyPacket.isDummy()) throw new UserError("The main part of this private key is not in this browser. Revoke it with GnuPG.");
  const unlocked = await unlockKey(key, passphrase);
  const { enums, revokeKey: revoke } = await openpgp();
  const { publicKey } = await revoke({ key: unlocked, reasonForRevocation: { flag: enums.reasonForRevocation[reason] }, format: "object" });
  return publicKey;
}
