import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { availableServers, baseFor, serverKey } from "../lib/servers.js";

const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url)));

test("defaults to production for anything unknown", () => {
  assert.equal(baseFor(undefined), "https://os.dali.dartmouth.edu");
  assert.equal(serverKey("toString"), "production");
  assert.equal(serverKey(42), "production");
});

test("maps each server to its base", () => {
  assert.equal(baseFor("staging"), "https://os-staging.dali.dartmouth.edu");
  assert.equal(baseFor("local"), "http://localhost:3001");
});

test("the developer manifest offers all three servers", () => {
  assert.deepEqual(availableServers(manifest.host_permissions), ["production", "staging", "local"]);
});

test("a store manifest without staging or localhost only offers production", () => {
  const store = ["https://dartmouth.emscloudservice.com/*", "https://os.dali.dartmouth.edu/*"];
  const available = availableServers(store);
  assert.deepEqual(available, ["production"]);
  assert.equal(baseFor("local", available), "https://os.dali.dartmouth.edu");
  assert.equal(baseFor("staging", available), "https://os.dali.dartmouth.edu");
});
