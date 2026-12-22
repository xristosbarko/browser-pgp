import assert from "node:assert/strict";
import { before, test } from "node:test";
import { BYTES, PASS, TEXT } from "./helpers.mjs";
import { openpgp } from "../docs/js/crypto/engine.js";
import { pgpInput } from "../docs/js/crypto/input.js";
import * as K from "../docs/js/crypto/keys.js";
import * as M from "../docs/js/crypto/messages.js";
import { explain } from "../docs/js/lib/errors.js";

let alice, bob;
const make = async name => K.describe(await K.generateKey({ name, email: `${name}@example.com`, passphrase: PASS }));
const open = async (armored, keys, pass = PASS) => M.decryptMessage(await M.parseMessage({ armored }), keys, pass);
const asPublic = k => K.describe(k.key.toPublic());

before(async () => { [alice, bob] = await Promise.all([make("alice"), make("bob")]); });

test("a new key is v4, protected, and valid for 2 years", async () => {
  assert.equal(alice.key.keyPacket.version, 4);
  assert.equal(K.isUnprotected(alice.key), false);
  assert.ok(alice.mine && alice.canEncrypt && alice.usable && !alice.problem);
  assert.equal(Math.round((await alice.key.getExpirationTime() - Date.now()) / 86_400_000), 730);
});

test("signed text round trip", async () => {
  const armor = await M.encryptMessage({ text: TEXT, recipients: [bob], signer: alice, passphrase: PASS });
  const { data, signature } = await open(armor, [bob, await asPublic(alice)]);
  // OpenPGP text uses CRLF line endings; the page's textarea turns them back into LF.
  assert.equal(new TextDecoder().decode(data).replaceAll("\r\n", "\n"), TEXT);
  assert.deepEqual(signature, { text: "Valid signature from alice <alice@example.com>.", kind: "ok" });
});

test("a file for two people opens with either key", async () => {
  const armor = await M.encryptMessage({ file: new File([BYTES], "x.bin"), recipients: [alice, bob] });
  for (const k of [alice, bob]) assert.ok(BYTES.equals((await open(armor, [k])).data));
});

test("the original file name comes back, made safe", async () => {
  const nameAfter = async name => (await open(await M.encryptMessage({ file: new File([BYTES], name), recipients: [bob] }), [bob])).filename;
  assert.equal(await nameAfter("αναφορά 2026.pdf"), "αναφορά 2026.pdf");
  assert.equal(await nameAfter("../../.bashrc"), "bashrc");
  assert.equal(await nameAfter("C:\\temp\\x.pdf"), "x.pdf");
  assert.equal(await nameAfter("invoice\u202Efdp.exe"), "invoicefdp.exe");
});

test("signature states", async () => {
  const signed = await M.encryptMessage({ text: "x", recipients: [bob], signer: alice, passphrase: PASS });
  assert.match((await open(signed, [bob])).signature.text, /do not have the sender/);
  const plain = await M.encryptMessage({ text: "x", recipients: [bob] });
  assert.match((await open(plain, [bob])).signature.text, /Not signed/);
});

test("errors are explained", async () => {
  const armor = await M.encryptMessage({ text: "x", recipients: [bob] });
  const says = (promise, pattern) => assert.rejects(promise, e => pattern.test(explain(e)) || assert.fail(explain(e)));
  await says(open(armor, [bob], "wrong"), /not correct/);
  await says(open(armor, [bob], ""), /Enter the passphrase/);
  await says(open(armor, [alice]), /None of your keys/);
  await says(open("", [bob]), /Paste a message/);
  await says(open(bob.key.toPublic().armor(), [bob]), /is a key, not a message/);
  await says(open("hello", [bob]), /not complete PGP text/);
  await says(K.parseKeys({ armored: "hello" }), /No PGP key found/);
  assert.throws(() => K.checkNewPassphrase("short", "short"), /at least 10/);
  assert.throws(() => K.checkNewPassphrase(PASS, "other"), /do not match/);
});

test("a tampered message is refused", async () => {
  const pgp = await openpgp();
  const binary = (await pgp.unarmor(await M.encryptMessage({ text: TEXT, recipients: [bob] }))).data;
  binary[binary.length - 5] ^= 1;
  await assert.rejects(M.parseMessage({ binary }).then(m => M.decryptMessage(m, [bob], PASS)));
});

test("merging never loses the private part", async () => {
  const pub = alice.key.toPublic();
  for (const [a, b] of [[alice.key, pub], [pub, alice.key]]) assert.ok((await K.mergeKeys(a, b)).isPrivate());
  assert.equal(await K.mergeKeys(undefined, pub), pub);
});

test("several key blocks, and binary keys, can be read", async () => {
  const [a, b] = [alice, bob].map(k => k.key.toPublic());
  assert.equal((await K.parseKeys({ armored: `note\n${a.armor()}\n\n${b.armor()}` })).length, 2);
  const input = await pgpInput({ file: new File([a.write()], "a.gpg") });
  assert.equal((await K.parseKeys(input))[0].getFingerprint(), alice.fpr);
});

test("an unprotected key is detected and can be protected", async () => {
  const bare = await K.unlockKey(alice.key, PASS);
  assert.ok(K.isUnprotected(bare));
  assert.ok(!K.isUnprotected(await K.protectKey(bare, PASS)));
});

test("keys are locked with the slowest hashing, and older keys still open", async () => {
  const cost = key => key.getKeys().map(k => k.keyPacket.s2k.getCount());
  const relocked = await K.protectKey(await K.unlockKey(alice.key, PASS), PASS);
  for (const key of [alice.key, relocked]) assert.deepEqual(cost(key), [65_011_712, 65_011_712]);

  const { privateKey: old } = await (await openpgp()).generateKey({ userIDs: [{ name: "old" }], passphrase: PASS, format: "object" });
  assert.deepEqual(cost(old), [16_777_216, 16_777_216]);
  assert.ok(K.isUnprotected(await K.unlockKey(old, PASS)));
});

const DAY = 86_400_000, YEAR = 365 * 24 * 3600;
const text = data => new TextDecoder().decode(data);
/** A key made 3 years ago that expired a year ago. */
const expiredKey = async (options = {}) => (await (await openpgp()).generateKey({
  userIDs: [{ name: "Old", comment: "work", email: "old@example.com" }, { name: "Second Name" }], passphrase: PASS,
  keyExpirationTime: 2 * YEAR, date: new Date(Date.now() - 3 * YEAR * 1000), format: "object", ...options,
})).privateKey;
const clearsign = async (key, content, date) => {
  const pgp = await openpgp();
  return pgp.sign({ message: await pgp.createCleartextMessage({ text: content }), signingKeys: await K.unlockKey(key, PASS), date });
};
const verify = async (armored, records) => M.verifyMessage(await M.parseMessage({ armored }), records);

test("an expired key can be renewed, and its past still works", async () => {
  const pgp = await openpgp(), old = await expiredKey(), then = new Date(Date.now() - 2.5 * YEAR * 1000);
  const oldMessage = await pgp.encrypt({ message: await pgp.createMessage({ text: "past" }), encryptionKeys: old.toPublic(), date: then });
  const oldSigned = await clearsign(old, "past", then);
  const before = await K.describe(old);
  assert.ok(before.renewable && !before.canEncrypt);

  await assert.rejects(K.renewKey(old, "wrong"), e => /not correct/.test(explain(e)));
  const renewed = await K.renewKey(old, PASS);
  assert.equal(renewed.isPrivate(), false);
  const after = await K.describe(await K.mergeKeys(old, renewed));
  assert.ok(after.mine && after.canEncrypt && !after.problem && !K.isUnprotected(after.key));
  assert.equal(after.fpr, before.fpr);
  assert.equal(after.name, before.name);
  assert.deepEqual(after.key.getUserIDs(), old.getUserIDs());
  assert.equal(Math.round((await after.key.getExpirationTime() - Date.now()) / DAY), 730);
  assert.equal(text((await open(oldMessage, [after])).data), "past");
  assert.equal((await verify(oldSigned, [after])).signature.kind, "ok");
  // Someone who has the old public key gets the new date by importing the new one.
  assert.ok((await K.describe(await K.mergeKeys(old.toPublic(), renewed))).canEncrypt);
});

test("renewal is offered only where it is safe and useful", async () => {
  const renewable = async key => (await K.describe(key)).renewable;
  assert.equal(await renewable(alice.key), true);
  assert.equal(await renewable(alice.key.toPublic()), false);
  assert.equal(await renewable(await expiredKey({ subkeys: [{ sign: true }, {}] })), false, "signing subkey");
  assert.equal(await renewable(await expiredKey({ date: new Date(), keyExpirationTime: 5 * YEAR })), false, "would be shortened");
  assert.equal(await renewable(await expiredKey({ keyExpirationTime: 0 })), false, "never expires");
});

test("a revoked key cannot encrypt, but still opens old messages", async () => {
  const carol = await make("carol"), armor = await M.encryptMessage({ text: "x", recipients: [carol] });
  await assert.rejects(K.revokeKey(carol.key, "wrong", "keyRetired"), e => /not correct/.test(explain(e)));
  const file = await K.revokeKey(carol.key, PASS, "keyCompromised");
  assert.equal(file.isPrivate(), false);
  assert.equal(file.revocationSignatures[0].reasonForRevocationFlag, 2);
  assert.equal((await K.describe(carol.key)).revoked, false, "the original is untouched");
  const [imported] = await K.parseKeys({ armored: file.armor() });
  const revoked = await K.describe(await K.mergeKeys(carol.key, imported));
  assert.ok(revoked.mine && revoked.revoked && !revoked.canEncrypt && !revoked.renewable && !K.isUnprotected(revoked.key));
  assert.equal(text((await open(armor, [revoked])).data), "x");
  const expired = await expiredKey();
  assert.ok((await K.describe(await K.mergeKeys(expired, await K.revokeKey(expired, PASS, "keyRetired")))).revoked, "expired keys too");
});

test("signed text is verified, and only the signed part is returned", async () => {
  const signed = await clearsign(alice.key, "pay 10\n- dash");
  const good = await verify(`UNSIGNED before\n${signed}\nUNSIGNED after`, [await asPublic(alice)]);
  assert.equal(text(good.data).replaceAll("\r\n", "\n"), "pay 10\n- dash");
  assert.equal(good.signature.kind, "ok");
  const changed = (await verify(signed.replace("pay 10", "pay 99"), [alice])).signature;
  assert.equal(changed.kind, "err");
  assert.match(changed.text, /changed after it was signed/);
  assert.match((await verify(signed, [bob])).signature.text, /do not have the sender/);
});
