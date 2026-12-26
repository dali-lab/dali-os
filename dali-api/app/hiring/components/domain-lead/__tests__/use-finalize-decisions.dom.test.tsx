// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

const m = vi.hoisted(() => ({ confirm: vi.fn(), error: vi.fn(), revalidate: vi.fn(), fetch: vi.fn() }));
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate: m.revalidate }) }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: m.confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: m.error }) }));

import { useFinalizeDecisions } from "../use-finalize-decisions";

let hook: ReturnType<typeof useFinalizeDecisions>;
function Probe() {
  hook = useFinalizeDecisions();
  return null;
}
const finalize = (ids: string[]) => act(async () => hook.finalize(ids));
const urls = () => m.fetch.mock.calls.map(([url]) => url);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", m.fetch);
  m.confirm.mockResolvedValue(true);
  m.fetch.mockResolvedValue({ ok: true, status: 200 });
  renderDom(<Probe />);
});

describe("useFinalizeDecisions", () => {
  it("asks once for the whole batch, then finalizes each", async () => {
    await finalize(["d1", "d2"]);
    expect(m.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Finalize 2 decisions?", confirmLabel: "Finalize" }));
    expect(urls()).toEqual(["/api/hiring/decisions/d1/finalize", "/api/hiring/decisions/d2/finalize"]);
    expect(m.error).not.toHaveBeenCalled();
    expect(m.revalidate).toHaveBeenCalledOnce();
  });

  it("asks before finalizing one", async () => {
    await finalize(["d1"]);
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Finalize this decision?" }));
    expect(urls()).toHaveLength(1);
  });

  it("finalizes nothing when cancelled or when there is nothing to finalize", async () => {
    m.confirm.mockResolvedValue(false);
    await finalize(["d1"]);
    await finalize([]);
    expect(m.confirm).toHaveBeenCalledOnce();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("carries on past failures and says how many didn't go through", async () => {
    m.fetch
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ alreadyFinalized: true }) });
    await finalize(["d1", "d2", "d3"]);
    expect(urls()).toHaveLength(3);
    expect(m.error).toHaveBeenCalledExactlyOnceWith("2 of 3 decisions couldn't be finalized. Try again.");
    expect(m.revalidate).toHaveBeenCalledOnce();
    expect(hook.finalizing).toEqual([]);
  });

  it("says why when the applicant has withdrawn", async () => {
    m.fetch.mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: "The applicant withdrew." }) });
    await finalize(["d1"]);
    expect(m.error).toHaveBeenCalledWith("The applicant withdrew.");
  });

  it("gives the server's reason for a single failure", async () => {
    m.fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: "Forbidden" }) });
    await finalize(["d1"]);
    expect(m.error).toHaveBeenCalledWith("Forbidden");
  });
});
