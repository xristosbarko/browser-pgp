import * as store from "./store.js";
import { openpgp } from "../crypto/engine.js";
import { describe, isUnprotected, mergeKeys, readStoredKey } from "../crypto/keys.js";

let records = [];
const listeners = new Set();

/** The current key records, sorted by name. Treat as read-only. */
export const all = () => records;
export const find = fpr => records.find(k => k.fpr === fpr);

/** Call fn with the records whenever they change. */
export const subscribe = fn => { listeners.add(fn); };

function publish(next) {
  records = next.sort((a, b) => a.name.localeCompare(b.name));
  for (const fn of listeners) fn(records);
}

export async function load() {
  const stored = await store.readAll();
  if (stored.length) await openpgp(); // if this fails, report it rather than showing an empty key list
  const read = await Promise.allSettled(stored.map(async r => describe(await readStoredKey(r.armor))));
  for (const r of read) if (r.status === "rejected") console.error("Skipping unreadable stored key", r.reason);
  publish(read.filter(r => r.status === "fulfilled").map(r => r.value));
}

/** Save keys, merging with stored copies, and return their records. */
export async function add(keys) {
  const merged = new Map();
  for (const key of keys) {
    const fpr = key.getFingerprint();
    // Merge with what is stored, not what is in memory: another tab may have changed it.
    const old = merged.get(fpr) ?? await store.readOne(fpr).then(r => r && readStoredKey(r.armor));
    merged.set(fpr, await mergeKeys(old, key));
  }
  if ([...merged.values()].some(isUnprotected)) throw new Error("Refusing to save a private key that has no passphrase.");
  await store.writeAll([...merged].map(([fpr, key]) => ({ fpr, armor: key.armor() })));
  const added = await Promise.all([...merged.values()].map(describe));
  if (added.some(k => k.mine)) navigator.storage?.persist?.().catch(() => {});
  publish([...records.filter(k => !merged.has(k.fpr)), ...added]);
  return added;
}

export async function remove(fpr) {
  await store.remove(fpr);
  publish(records.filter(k => k.fpr !== fpr));
}
