import { expect, it, vi } from "vitest";
import { labSafeClientAction } from "../lab-save-client";

const run = (intent: string, serverAction: () => Promise<unknown>) =>
  labSafeClientAction({ request: new Request("http://localhost/x", { method: "POST", body: new URLSearchParams({ intent }) }), serverAction });
const dropped = () => Promise.reject(new TypeError("Failed to fetch"));

it("passes the server's answer through", async () => {
  expect(await run("lab-files-save", vi.fn().mockResolvedValue({ ok: true }))).toEqual({ ok: true });
});

it("turns a dropped lab save into an offline result", async () => {
  expect(await run("lab-files-save", dropped)).toEqual({ ok: false, offline: true });
});

it("leaves redirects and other actions alone", async () => {
  const redirect = new Response(null, { status: 302 });
  await expect(run("lab-files-save", () => Promise.reject(redirect))).rejects.toBe(redirect);
  await expect(run("complete", dropped)).rejects.toThrow("Failed to fetch");
});
