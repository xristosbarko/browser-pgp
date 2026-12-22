import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

export const DOCS = path.resolve(import.meta.dirname, "../docs");
export const PASS = "correct horse battery";
export const GPG_PASS = "gpg side passphrase";
export const TEXT = "Γειά σου κόσμε 🔐\nline 2";
export const BYTES = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919 >> 3) & 255));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".txt": "text/plain" };
const first = paths => paths.find(p => p && fs.existsSync(p));
const CHROME = first([process.env.CHROME_PATH, "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]);
const FIREFOX = first([process.env.FIREFOX_PATH, "/usr/bin/firefox", "/Applications/Firefox.app/Contents/MacOS/firefox"]);

export const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "bpgp-"));

export async function serve(root = DOCS) {
  const server = http.createServer((req, res) => {
    const file = path.join(root, path.normalize(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(root) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** GnuPG with its own throwaway keyring. */
export function gnupg() {
  const home = tempDir();
  const run = (args, input) => execFileSync("gpg", ["--homedir", home, "--batch", "--yes", "--pinentry-mode", "loopback", "--trust-model", "always", ...args], { input, stdio: ["pipe", "pipe", "pipe"] });
  return {
    run,
    create: (name, algo = "default", passphrase = GPG_PASS, extra = []) =>
      run([...extra, "--passphrase", passphrase, "--quick-generate-key", `${name} <${name}@example.com>`, algo, "default", "1y"]),
    /** A signing key plus an encryption subkey, for algorithms where "default" usage is not enough. */
    createPair(name, signing, encryption) {
      run(["--passphrase", GPG_PASS, "--quick-generate-key", `${name} <${name}@example.com>`, signing, "sign", "1y"]);
      const fpr = run(["--list-keys", "--with-colons", `${name}@example.com`]).toString().match(/^fpr:+([0-9A-F]+)/m)[1];
      run(["--passphrase", GPG_PASS, "--quick-add-key", fpr, encryption, "encr", "1y"]);
    },
    publicKey: name => run(["--armor", "--export", `${name}@example.com`]).toString(),
    privateKey: name => run(["--passphrase", GPG_PASS, "--armor", "--export-secret-keys", `${name}@example.com`]).toString(),
    encrypt: (to, { from, args = ["--armor"], data = TEXT } = {}) =>
      run(["--passphrase", GPG_PASS, "--encrypt", "-r", `${to}@example.com`, ...(from ? ["--sign", "-u", `${from}@example.com`] : []), ...args], data),
    /** Decrypts, and fails unless a good signature is present when signed is true. */
    decrypt(data, { signed = false } = {}) {
      const file = path.join(home, "in"), status = path.join(home, "status");
      fs.writeFileSync(file, data);
      const out = run(["--passphrase", GPG_PASS, "--status-file", status, "--decrypt", file]);
      if (signed && !fs.readFileSync(status, "utf8").includes("GOODSIG")) throw new Error("no good signature");
      return out;
    },
    close() {
      execFileSync("gpgconf", ["--homedir", home, "--kill", "all"]);
      fs.rmSync(home, { recursive: true, force: true });
    },
  };
}

/** The site open in a real browser, with shorthand for its forms. */
export async function openSite(browserName = "chrome", root = DOCS) {
  const executablePath = browserName === "firefox" ? FIREFOX : CHROME;
  if (!executablePath) throw new Error(`${browserName} not found. Set ${browserName.toUpperCase()}_PATH.`);
  const server = await serve(root), downloads = tempDir();
  const browser = await puppeteer.launch({ browser: browserName, executablePath, headless: true });
  const page = await browser.newPage();
  const problems = [], requests = [];
  page.on("pageerror", e => problems.push(e.message));
  page.on("console", m => { if (m.type() === "error") problems.push(m.text()); });
  page.on("request", r => requests.push(r.url()));
  if (browserName === "chrome") {
    const cdp = await browser.target().createCDPSession();
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  }
  const site = {
    page, server, problems, requests,
    ready: () => page.waitForFunction(() => document.querySelector("#keys-mine li")),
    async goto() { await page.goto(server.url); await site.ready(); },
    view: name => page.evaluate(h => { location.hash = h; }, name),
    open: name => page.$eval(`#view-keys [data-open=${name}]`, b => b.click()),
    set: (id, value) => page.$eval(`#${id}`, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, String(value)),
    get: id => page.$eval(`#${id}`, e => e.value ?? e.textContent),
    async submit(id) {
      await page.$eval(`#${id}`, f => f.requestSubmit());
      await page.waitForFunction(f => !document.querySelector(`#${f} [type=submit]`).disabled, {}, id);
    },
    async attach(composer, file) {
      const [chooser] = await Promise.all([page.waitForFileChooser(), page.click(`#${composer} .attach`)]);
      await chooser.accept([file]);
      await page.waitForFunction(c => !document.querySelector(`#${c} .chip`).hidden, {}, composer);
    },
    async importKey(armor) { await site.open("import"); await site.set("imp-in", armor); await site.submit("imp-form"); },
    async createKey(name) {
      await site.open("gen");
      for (const [id, v] of Object.entries({ "gen-name": name, "gen-email": `${name}@example.com`, "gen-pass": PASS, "gen-pass2": PASS })) await site.set(id, v);
      await site.submit("gen-form");
    },
    /** Press a button of the key whose row mentions name. */
    keyButton: (name, label) => page.$$eval(".keys > li", (rows, name, label) =>
      [...rows.find(r => r.textContent.includes(name)).querySelectorAll("button")].find(b => b.textContent === label).click(), name, label),
    recipients: (...names) => page.$$eval(".pick", (rows, names) => rows.forEach(row => {
      const box = row.querySelector("input");
      if (box.checked !== names.some(n => row.textContent.includes(n))) box.click();
    }), names),
    async decrypt(armor, passphrase) { await site.set("dec-in", armor); await site.set("dec-pass", passphrase); await site.submit("dec-form"); },
    keyCount: () => page.$$eval(".keys > li:not(.none)", e => e.length),
    async downloaded(name) {
      const file = path.join(downloads, name);
      for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise(r => setTimeout(r, 50));
      return fs.readFileSync(file);
    },
    async close() { await browser.close(); server.close(); fs.rmSync(downloads, { recursive: true, force: true }); },
  };
  return site;
}
