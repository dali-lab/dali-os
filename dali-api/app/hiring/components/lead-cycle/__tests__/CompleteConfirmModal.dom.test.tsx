// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getButton, renderDom } from "~/test-utils/render";
import { CompleteConfirmModal } from "../LeadCycleModals";

const fetchMock = vi.fn();
const onClose = vi.fn();
const onCompleted = vi.fn();
const onError = vi.fn();
const reply = (status: number, body: unknown = {}) => fetchMock.mockResolvedValueOnce({ ok: status === 200, status, json: async () => body });
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
const press = (label: string) => act(async () => getButton(document, label).click());
const mount = () => renderDom(<CompleteConfirmModal cycleId="c1" onClose={onClose} onCompleted={onCompleted} onError={onError} />);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("CompleteConfirmModal", () => {
  it("changes nothing until Complete cycle is clicked", async () => {
    mount();
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    await press("Cancel");
    expect(onClose).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("completes when nothing is outstanding", async () => {
    reply(200);
    mount();
    await press("Complete cycle");
    expect(sent()).toEqual([{ newStatus: "Completed", force: false }]);
    expect(onCompleted).toHaveBeenCalledOnce();
  });

  it("lists unfinished work and completes only when told to anyway", async () => {
    reply(409, { pendingInterviews: 1, undecidedApplications: 2 });
    mount();
    await press("Complete cycle");
    expect(onCompleted).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("1 interview not yet completed");
    expect(document.body.textContent).toContain("2 applicants without a released decision");
    reply(200);
    await press("Complete anyway");
    expect(sent()[1]).toEqual({ newStatus: "Completed", force: true });
    expect(onCompleted).toHaveBeenCalledOnce();
  });

  it("reports a refusal and a lost connection", async () => {
    reply(403, { error: "Forbidden" });
    mount();
    await press("Complete cycle");
    expect(onError).toHaveBeenLastCalledWith("Forbidden");
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await press("Complete cycle");
    expect(onError).toHaveBeenLastCalledWith("Couldn't complete the cycle. Check your connection and try again.");
    expect(onCompleted).not.toHaveBeenCalled();
  });
});
