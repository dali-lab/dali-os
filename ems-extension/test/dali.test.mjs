import { test } from "node:test";
import assert from "node:assert/strict";
import { createDaliClient, handleDaliMessage } from "../lib/dali.js";

const BASE = "http://localhost:3001";

function fakeFetch(status, body, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (body === undefined) throw new SyntaxError("no json");
        return body;
      },
    };
  };
}

const listBody = { me: { firstName: "Ada", lastName: "L", email: null, phone: null }, items: [{ id: "o1", title: "Web" }] };
const offeringBody = { id: "o1", title: "Web", headcount: 25, sessions: [{ sessionId: "s1", date: "2027-01-15" }] };

test("list sends the cookie and asks for JSON", async () => {
  const calls = [];
  const res = await createDaliClient(BASE, fakeFetch(200, listBody, calls)).list();
  assert.deepEqual(res, { ok: true, base: BASE, data: listBody });
  assert.equal(calls[0].url, `${BASE}/api/ems/sources/education`);
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(calls[0].init.headers.Accept, "application/json");
});

test("get encodes the offering id", async () => {
  const calls = [];
  await createDaliClient(BASE, fakeFetch(200, offeringBody, calls)).get("a/b");
  assert.equal(calls[0].url, `${BASE}/api/ems/sources/education/a%2Fb`);
});

test("save PATCHes the JSON body", async () => {
  const calls = [];
  const body = { emsReservationId: 1, sessions: [] };
  const res = await createDaliClient(BASE, fakeFetch(200, { saved: ["s1"], skipped: [] }, calls)).save("o1", body);
  assert.equal(res.ok, true);
  assert.equal(calls[0].url, `${BASE}/api/ems/sources/education/o1/bookings`);
  assert.equal(calls[0].init.method, "PATCH");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[0].init.body, JSON.stringify(body));
  assert.equal(calls[0].init.credentials, "include");
});

test("401 means signed out", async () => {
  const res = await createDaliClient(BASE, fakeFetch(401, { error: "Unauthorized" })).list();
  assert.equal(res.ok, false);
  assert.equal(res.signedOut, true);
  assert.equal(res.base, BASE);
});

test("403 says only Core and Admin can book", async () => {
  const res = await createDaliClient(BASE, fakeFetch(403, { error: "Forbidden" })).list();
  assert.equal(res.forbidden, true);
  assert.match(res.error, /Core and Admin/);
});

test("other errors pass the server's message through", async () => {
  const res = await createDaliClient(BASE, fakeFetch(400, { error: "emsReservationId must be a positive integer." })).save("o1", {});
  assert.deepEqual(res, { ok: false, base: BASE, status: 400, error: "emsReservationId must be a positive integer." });
  const bare = await createDaliClient(BASE, fakeFetch(500, undefined)).list();
  assert.equal(bare.error, "DALI OS returned an error (500).");
});

test("a network failure says DALI OS is unreachable", async () => {
  const res = await createDaliClient(BASE, async () => {
    throw new TypeError("Failed to fetch");
  }).list();
  assert.match(res.error, /Couldn't reach DALI OS/);
});

test("a response in the wrong shape asks for an update", async () => {
  for (const [op, body] of [
    ["list", { items: "nope" }],
    ["get", { id: "o1", sessions: [] }],
    ["save", { saved: [] }],
  ]) {
    const res = await createDaliClient(BASE, fakeFetch(200, body))[op]("o1", {});
    assert.equal(res.ok, false, op);
    assert.match(res.error, /Update the extension/, op);
  }
});

test("messages route to the client and reject bad input", async () => {
  const client = {
    list: async () => "list",
    get: async (id) => `get:${id}`,
    save: async (id, body) => `save:${id}:${body.emsReservationId}`,
  };
  assert.equal(await handleDaliMessage({ op: "list" }, client), "list");
  assert.equal(await handleDaliMessage({ op: "get", id: "o1" }, client), "get:o1");
  assert.equal(await handleDaliMessage({ op: "save", id: "o1", body: { emsReservationId: 7 } }, client), "save:o1:7");
  assert.equal((await handleDaliMessage({ op: "get" }, client)).ok, false);
  assert.equal((await handleDaliMessage({ op: "save", id: "o1", body: [] }, client)).ok, false);
  assert.equal((await handleDaliMessage({ op: "drop" }, client)).ok, false);
  assert.equal((await handleDaliMessage(null, client)).ok, false);
});
