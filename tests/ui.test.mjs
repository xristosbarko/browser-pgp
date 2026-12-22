import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { DOCS, PASS, openSite, serve, tempDir } from "./helpers.mjs";

let site;
before(async () => { site = await openSite(); await site.goto(); });
after(() => site?.close());

test("modulepreload lists every module", () => {
  const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
  const listed = [...html.matchAll(/modulepreload" href="([^"]+)"/g)].map(m => m[1]).sort();
  const actual = fs.globSync("js/**/*.js", { cwd: DOCS }).filter(f => f !== "js/main.js").sort();
  assert.deepEqual(listed, actual);
});

test("first visit explains what to do", async () => {
  assert.equal(await site.page.$eval("#enc-empty", e => e.hidden), false);
  assert.equal(await site.page.$eval("#enc-form", e => e.hidden), true);
});

test("key creation rejects mismatched passphrases, then works", async () => {
  await site.open("gen");
  for (const [id, v] of Object.entries({ "gen-name": "alice", "gen-email": "alice@example.com", "gen-pass": PASS, "gen-pass2": "something else" })) await site.set(id, v);
  await site.submit("gen-form");
  assert.match(await site.get("gen-msg"), /do not match/);
  await site.set("gen-pass2", PASS);
  await site.submit("gen-form");
  assert.match(await site.get("keys-msg"), /Key created/);
  assert.match((await site.downloaded("alice@example.com-private.asc")).toString(), /BEGIN PGP PRIVATE KEY/);
  assert.equal(await site.get("gen-pass"), "", "passphrase is cleared");
});

test("reopening a dialog at once keeps what is typed next", async () => {
  await site.page.evaluate(() => {
    const open = document.querySelector("#view-keys [data-open=gen]"), close = document.querySelector("#dlg-gen [data-close]");
    open.click(); close.click(); open.click();
    document.getElementById("gen-name").value = "typed";
  });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(await site.get("gen-name"), "typed");
  await site.page.$eval("#dlg-gen [data-close]", b => b.click());
  await site.page.waitForFunction(() => document.getElementById("gen-name").value === "");
});

/** Drag onto an element and drop. Returns whether the page took over the drop from the browser. */
const dragDrop = (selector, { names = [], size, text, release = true }) => site.page.evaluate(({ selector, names, size, text, release }) => {
  const files = names.map(n => {
    const f = new File(["x"], n);
    if (size) Object.defineProperty(f, "size", { value: size });
    return f;
  });
  let taken;
  for (const type of release ? ["dragover", "drop"] : ["dragover"]) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    e.dataTransfer = { files, types: text ? ["text/plain"] : ["Files"] };
    taken = !document.querySelector(selector).dispatchEvent(e);
  }
  return taken;
}, { selector, names, size, text, release });
const chip = id => site.page.$eval(`#${id} .chip`, e => e.hidden ? null : e.querySelector(".chip-name").textContent);
const shows = async v => { await site.view(v); await site.page.waitForSelector(`#view-${v}:not([hidden])`); };

test("files can be dropped on the field or anywhere on the page", async () => {
  for (const [view, id] of [["encrypt", "enc-composer"], ["decrypt", "dec-composer"]]) {
    await shows(view);
    for (const target of [`#${id} .attach`, "footer"]) {
      const name = `${view}-${target.length}.txt`;
      assert.ok(await dragDrop(target, { names: [name] }));
      assert.equal(await chip(id), name);
    }
    await site.page.click(`#${id} .chip button`);
  }
});

test("an open Import dialog gets the file, not the page behind it", async () => {
  await shows("encrypt");
  await site.open("import");
  await dragDrop("#dlg-import", { names: ["key.asc"] });
  assert.equal(await chip("imp-composer"), "key.asc");
  assert.equal(await chip("enc-composer"), null);
  await site.page.$eval("#dlg-import [data-close]", b => b.click());
  await site.page.waitForFunction(() => document.querySelector("#imp-composer .chip").hidden);
});

test("a drop with nowhere to go is ignored, and dragged text is left alone", async () => {
  await shows("keys");
  assert.ok(await dragDrop("#view-keys", { names: ["x.txt"] }));
  for (const id of ["enc-composer", "dec-composer", "imp-composer"]) assert.equal(await chip(id), null);
  await shows("encrypt");
  assert.equal(await dragDrop("#enc-in", { text: true }), false);
});

test("several files, or one over the limit, are refused in the form", async () => {
  await dragDrop("#enc-composer", { names: ["a", "b"] });
  assert.match(await site.get("enc-msg"), /one file at a time/);
  await dragDrop("#enc-composer", { names: ["big.bin"], size: 201 * 1024 * 1024 });
  assert.match(await site.get("enc-msg"), /over 200 MB/);
  assert.equal(await chip("enc-composer"), null);
});

test("the field is highlighted only while a file is held over the page", async () => {
  await dragDrop("header", { names: ["a"], release: false });
  assert.ok(await site.page.$("#enc-composer.over"));
  await site.page.waitForFunction(() => !document.querySelector(".over"), { timeout: 3000 });
});

test("keys survive a reload and are stored protected", async () => {
  await site.page.reload();
  await site.ready();
  assert.equal(await site.keyCount(), 1);
  const stored = await site.page.evaluate(() => new Promise(resolve => {
    indexedDB.open("browser-pgp", 1).onsuccess = e => {
      e.target.result.transaction("keys").objectStore("keys").getAll().onsuccess = r => { e.target.result.close(); resolve(r.target.result); };
    };
  }));
  assert.deepEqual(Object.keys(stored[0]).sort(), ["armor", "fpr"]);
});

test("nothing can be sent to another site", async () => {
  const errors = site.problems.length;
  const sent = await site.page.evaluate(() => fetch("https://example.com/").then(() => true, () => false));
  assert.equal(sent, false);
  assert.ok(site.problems.splice(errors).some(p => /Content Security Policy/.test(p)));
  const outside = site.requests.filter(u => !u.startsWith(site.server.url) && !u.startsWith("blob:") && u !== "https://example.com/");
  assert.deepEqual(outside, []);
});

test("no sideways scrolling on a phone", async () => {
  await site.page.setViewport({ width: 360, height: 740 });
  for (const v of ["encrypt", "decrypt", "keys"]) {
    await site.view(v);
    await site.page.waitForSelector(`#view-${v}:not([hidden])`);
    assert.ok(await site.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), v);
  }
});

test("only the open tab is marked as current", async () => {
  await site.view("decrypt");
  await site.page.waitForSelector("#view-decrypt:not([hidden])");
  assert.deepEqual(await site.page.$$eval("[aria-current]", links => links.map(a => a.hash)), ["#decrypt"]);
});

test("an unprotected private key never reaches storage", async () => {
  const result = await site.page.evaluate(async pass => {
    const load = path => import(new URL(path, location.href));
    const [keyring, { generateKey, isUnprotected, readStoredKey, unlockKey }, { readAll }] =
      await Promise.all(["js/state/keyring.js", "js/crypto/keys.js", "js/state/store.js"].map(load));
    const add = key => keyring.add([key]).then(() => "saved", e => e.message);
    const stranger = await generateKey({ name: "x", email: "x@example.com", passphrase: pass });
    const refused = await add(await unlockKey(stranger, pass));
    // An unlocked copy of a key we already have: the locked one must win.
    const merged = await add(await unlockKey(keyring.all()[0].key, pass));
    const stored = await Promise.all((await readAll()).map(r => readStoredKey(r.armor)));
    return { refused, merged, stored: stored.map(isUnprotected) };
  }, PASS);
  assert.match(result.refused, /Refusing to save/);
  assert.equal(result.merged, "saved");
  assert.deepEqual(result.stored, [false]);
});

test("renewing asks for the right passphrase and downloads a backup", async () => {
  await site.keyButton("alice", "Renew");
  await site.set("renew-pass", "wrong");
  await site.submit("renew-form");
  assert.match(await site.get("renew-msg"), /not correct/);
  await site.set("renew-pass", PASS);
  await site.submit("renew-form");
  assert.match(await site.get("keys-msg"), /Key renewed/);
  assert.equal(await site.get("renew-pass"), "", "passphrase is cleared");
});

test("a revocation file can be saved for later, then imported to revoke the key", async () => {
  await site.keyButton("alice", "Revoke");
  await site.page.$eval("#revoke-later", b => b.click());
  await site.set("revoke-pass", PASS);
  await site.submit("revoke-form");
  assert.match(await site.get("keys-msg"), /still works/);
  assert.ok(!(await site.get("keys-mine")).includes("Revoked"));
  await site.importKey((await site.downloaded("alice@example.com-revoked.asc")).toString());
  await site.page.reload();
  await site.ready();
  const mine = await site.get("keys-mine");
  assert.ok(mine.includes("alice") && mine.includes("Revoked") && !mine.includes("Renew"));
});

test("a deleted key stays deleted", async () => {
  await site.page.$$eval("#keys-mine button", b => b.find(x => x.textContent === "Delete").click());
  await site.submit("del-form");
  assert.match(await site.get("keys-msg"), /Deleted alice/);
  await site.page.reload();
  await site.ready();
  assert.equal(await site.keyCount(), 0);
});

test("the page refuses to run inside a frame", async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html><link rel="icon" href="data:,"><iframe src="${site.server.url}"></iframe>`);
  const outer = await serve(dir);
  try {
    await site.page.goto(outer.url);
    const frame = await site.page.waitForFrame(f => f.url() === site.server.url, { timeout: 5000 });
    await frame.waitForFunction(() => document.body.textContent.startsWith("Open this page directly"), { timeout: 5000 });
  } finally {
    outer.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test("no browser errors", () => assert.deepEqual(site.problems, []));
