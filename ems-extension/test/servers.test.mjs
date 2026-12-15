import { test } from "node:test";
import assert from "node:assert/strict";
import { baseFor, serverKey } from "../lib/servers.js";

test("defaults to production for anything unknown", () => {
  assert.equal(baseFor(undefined), "https://os.dali.dartmouth.edu");
  assert.equal(serverKey("toString"), "production");
  assert.equal(serverKey(42), "production");
});

test("maps each server to its base", () => {
  assert.equal(baseFor("staging"), "https://os-staging.dali.dartmouth.edu");
  assert.equal(baseFor("local"), "http://localhost:3001");
});
