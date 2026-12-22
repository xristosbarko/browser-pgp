// IndexedDB records are { fpr, armor }. Private keys must be passphrase-protected before they get here.
// Changing the database name, version or record shape would orphan keys people have already saved.
const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open("browser-pgp", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("keys", { keyPath: "fpr" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Run fn in one transaction and resolve with its request's result once committed. */
async function transact(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("keys", mode);
      const request = fn(tx.objectStore("keys"));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const readAll = () => transact("readonly", s => s.getAll());
export const readOne = fpr => transact("readonly", s => s.get(fpr));
export const writeAll = records => transact("readwrite", s => { for (const r of records) s.put(r); });
export const remove = fpr => transact("readwrite", s => s.delete(fpr));
