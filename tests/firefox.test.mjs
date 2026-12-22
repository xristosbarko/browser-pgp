import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PASS, TEXT, openSite } from "./helpers.mjs";

let site;
before(async () => { site = await openSite("firefox"); await site.goto(); });
after(() => site?.close());

test("create a key, encrypt, sign and decrypt in Firefox", async () => {
  await site.createKey("alice");
  assert.match(await site.get("keys-msg"), /Key created/);
  await site.view("encrypt");
  await site.recipients("alice");
  await site.page.$eval("#enc-sign", e => e.click());
  await site.set("enc-in", TEXT);
  await site.set("enc-pass", PASS);
  await site.submit("enc-form");
  await site.decrypt(await site.get("enc-out"), PASS);
  assert.equal(await site.get("dec-out"), TEXT);
  assert.match(await site.get("dec-sig"), /Valid signature from alice/);
});
