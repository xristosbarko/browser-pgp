import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { BYTES, GPG_PASS, PASS, TEXT, gnupg, openSite, tempDir } from "./helpers.mjs";

let gpg, site;
const files = tempDir();

before(async () => {
  gpg = gnupg();
  gpg.create("bob");
  gpg.create("ghost");
  gpg.create("naked", "default", "");
  gpg.create("old", "default", GPG_PASS, ["--faked-system-time", "20200101T000000"]);
  site = await openSite();
  await site.goto();
  await site.createKey("alice");
  gpg.run(["--passphrase", PASS, "--import"], await site.downloaded("alice@example.com-private.asc"));
  await site.importKey(gpg.publicKey("bob") + gpg.publicKey("old"));
});
after(async () => { await site?.close(); gpg?.close(); fs.rmSync(files, { recursive: true, force: true }); });

test("two public keys import together, and the expired one is not offered", async () => {
  assert.match(await site.get("keys-msg"), /bob.*old.*fingerprint/);
  const offered = await site.get("enc-rcpts");
  assert.ok(offered.includes("bob") && !offered.includes("old"));
});

test("site to gpg: signed text, wrong passphrase, and a binary file", async () => {
  await site.view("encrypt");
  await site.recipients("bob");
  await site.page.click("#enc-sign");
  await site.set("enc-in", TEXT);
  await site.set("enc-pass", "wrong");
  await site.submit("enc-form");
  assert.match(await site.get("enc-msg"), /not correct/);
  await site.set("enc-pass", PASS);
  await site.submit("enc-form");
  assert.equal(gpg.decrypt(await site.get("enc-out"), { signed: true }).toString(), TEXT);

  fs.writeFileSync(path.join(files, "δοκιμή.bin"), BYTES);
  await site.attach("enc-composer", path.join(files, "δοκιμή.bin"));
  await site.set("enc-pass", PASS);
  await site.submit("enc-form");
  assert.ok(BYTES.equals(gpg.decrypt(await site.downloaded("δοκιμή.bin.asc"), { signed: true })));
});

test("gpg to site: text", async t => {
  const cases = [
    ["signed", gpg.encrypt("alice", { from: "bob" }), PASS, /Valid signature from bob/],
    ["unknown signer", gpg.encrypt("alice", { from: "ghost" }), PASS, /do not have the sender/],
    ["hidden recipient", gpg.encrypt("alice", { args: ["--armor", "--throw-keyids"] }), PASS, /Not signed/],
    ["password only", gpg.run(["--passphrase", "symmetric", "--symmetric", "--armor"], TEXT), "symmetric", /Not signed/],
  ];
  await site.view("decrypt");
  for (const [name, armor, pass, signature] of cases) await t.test(name, async () => {
    await site.decrypt(armor, pass);
    assert.equal(await site.get("dec-out"), TEXT, await site.get("dec-msg"));
    assert.match(await site.get("dec-sig"), signature);
  });
  await t.test("wrong passphrase", async () => {
    await site.decrypt(gpg.encrypt("alice"), "bad");
    assert.match(await site.get("dec-msg"), /not correct/);
  });
  await t.test("no matching key", async () => {
    await site.decrypt(gpg.encrypt("bob"), PASS);
    assert.match(await site.get("dec-msg"), /None of your keys/);
  });
});

test("gpg to site: binary .gpg file", async () => {
  fs.writeFileSync(path.join(files, "x.bin.gpg"), gpg.encrypt("alice", { from: "bob", args: [], data: BYTES }));
  await site.view("decrypt");
  await site.attach("dec-composer", path.join(files, "x.bin.gpg"));
  await site.set("dec-pass", PASS);
  await site.submit("dec-form");
  await site.page.$eval("#dec-download", b => b.click());
  assert.ok(BYTES.equals(await site.downloaded("x.bin")));
  await site.page.$eval("#dec-composer .chip button", b => b.click());
});

test("a pasted message holding a PDF keeps its name", async () => {
  const pdf = path.join(files, "report.pdf");
  fs.writeFileSync(pdf, Buffer.concat([Buffer.from("%PDF-1.7\n"), BYTES]));
  await site.view("encrypt");
  await site.page.$eval("#enc-composer .chip button", b => b.click());
  await site.recipients("alice");
  await site.attach("enc-composer", pdf);
  await site.set("enc-pass", PASS);
  await site.submit("enc-form");
  const fromSite = (await site.downloaded("report.pdf.asc")).toString();
  const fromGpg = gpg.run(["--armor", "--output", "-", "--encrypt", "-r", "alice@example.com", pdf]);
  await site.view("decrypt");
  for (const armor of [fromSite, fromGpg]) {
    await site.decrypt(armor, PASS);
    assert.equal(await site.get("dec-file-name"), "report.pdf", await site.get("dec-msg"));
  }
  await site.page.$eval("#dec-download", b => b.click());
  assert.ok(fs.readFileSync(pdf).equals(await site.downloaded("report.pdf")));
});

test("private keys made by gpg", async t => {
  gpg.createPair("rsa", "rsa3072", "rsa3072");
  gpg.createPair("nist", "nistp256", "nistp256");
  gpg.createPair("brainpool", "brainpoolP256r1", "brainpoolP256r1");
  for (const name of ["bob", "rsa", "nist", "brainpool"]) await t.test(name, async () => {
    await site.importKey(gpg.privateKey(name));
    await site.decrypt(gpg.encrypt(name, { from: name }), GPG_PASS);
    assert.equal(await site.get("dec-out"), TEXT, `${await site.get("imp-msg")} ${await site.get("dec-msg")}`);
    assert.match(await site.get("dec-sig"), /Valid signature/);
  });
});

test("importing a public key keeps the private key", async () => {
  await site.importKey(gpg.publicKey("bob"));
  assert.ok((await site.get("keys-mine")).includes("bob"));
});

test("a private key without a passphrase must get one", async () => {
  await site.importKey(gpg.run(["--armor", "--export-secret-keys", "naked@example.com"]));
  assert.equal(await site.page.$eval("#imp-protect", e => e.hidden), false);
  assert.ok(!(await site.get("keys-mine")).includes("naked"));
  await site.set("imp-pass", PASS);
  await site.set("imp-pass2", PASS);
  await site.submit("imp-form");
  await site.decrypt(gpg.encrypt("naked"), PASS);
  assert.equal(await site.get("dec-out"), TEXT);
});

test("gpg to site: signed text, pasted or from a file", async () => {
  const signed = gpg.run(["--passphrase", GPG_PASS, "-u", "bob@example.com", "--clearsign"], TEXT);
  fs.writeFileSync(path.join(files, "note.asc"), signed);
  await site.view("decrypt");
  await site.set("dec-in", signed);
  await site.page.waitForFunction(() => /No passphrase/.test(document.querySelector("#dec-hint").textContent));
  await site.submit("dec-form");
  for (const from of ["pasted", "file"]) {
    if (from === "file") {
      await site.attach("dec-composer", path.join(files, "note.asc"));
      await site.submit("dec-form");
    }
    assert.equal((await site.get("dec-out")).trimEnd(), TEXT, await site.get("dec-msg"));
    assert.match(await site.get("dec-sig"), /Valid signature from bob/);
  }
  await site.page.$eval("#dec-composer .chip button", b => b.click());
});

test("gpg accepts a key renewed or revoked on the site", async () => {
  const listed = () => gpg.run(["--list-keys", "--with-colons", "bob@example.com"]).toString().split("\n").map(l => l.split(":"));
  const lines = type => listed().filter(l => l[0] === type);
  await site.keyButton("bob", "Renew");
  await site.set("renew-pass", GPG_PASS);
  await site.submit("renew-form");
  assert.match(await site.get("keys-msg"), /Key renewed/, await site.get("renew-msg"));
  gpg.run(["--passphrase", GPG_PASS, "--import"], await site.downloaded("bob@example.com-private.asc"));
  for (const type of ["pub", "sub"]) assert.equal(Math.round((lines(type)[0][6] * 1000 - Date.now()) / 86_400_000), 730, type);

  await site.keyButton("bob", "Revoke");
  await site.set("revoke-pass", GPG_PASS);
  await site.submit("revoke-form");
  assert.match(await site.get("keys-msg"), /Revoked bob/, await site.get("revoke-msg"));
  gpg.run(["--import"], await site.downloaded("bob@example.com-revoked.asc"));
  assert.equal(lines("pub")[0][1], "r");
});

test("no browser errors", () => assert.deepEqual(site.problems, []));
