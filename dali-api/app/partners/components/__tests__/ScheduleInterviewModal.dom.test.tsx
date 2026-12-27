// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/calendar/components/CreateEventModal", () => ({
  CreateEventModal: ({ onCreated }: { onCreated: (id: string) => void }) => <button onClick={() => onCreated("m1")}>Create</button>,
}));

import { ScheduleInterviewModal } from "../ScheduleInterviewModal";

const onClose = vi.fn();
const onScheduled = vi.fn();
let linkAnswers: (() => Response)[];
let links: string[];

beforeEach(() => {
  onClose.mockReset();
  onScheduled.mockReset();
  links = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body: string }) => {
    if (url === "/api/scheduling-data") return Response.json({ currentUserId: "u1" });
    links.push(`${url} ${init!.body}`);
    return linkAnswers.shift()!();
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function schedule() {
  renderDom(
    <ToastProvider>
      <ScheduleInterviewModal applicationId="a1" partnerName="Ada" partnerEmail="ada@example.com" onClose={onClose} onScheduled={onScheduled} />
    </ToastProvider>,
  );
  await act(async () => {});
  await act(async () => getButton(document.body, "Create").click());
}
const LINK = '/api/partner-applications/a1/meetings/link {"scheduledMeetingId":"m1"}';
const alert = () => document.querySelector("[role=alert]")?.textContent ?? "";

it("closes quietly once the meeting is on the application", async () => {
  linkAnswers = [() => Response.json({ ok: true })];
  await schedule();
  expect(onClose).toHaveBeenCalledOnce();
  expect(onScheduled).toHaveBeenCalledOnce();
  expect(alert()).toBe("");
});

it.each([
  ["is refused", () => Response.json({ error: "x" }, { status: 500 })],
  ["never gets through", () => { throw new TypeError("offline"); }],
])("says so when the link %s, and Try again posts only the link", async (_name, fail) => {
  linkAnswers = [fail, () => Response.json({ ok: true })];
  await schedule();
  expect(onClose).toHaveBeenCalledOnce();
  expect(alert()).toContain("The meeting was created, but it isn't on this application yet.");
  await act(async () => getButton(document.body, "Try again").click());
  expect(links).toEqual([LINK, LINK]);
  expect(onScheduled).toHaveBeenCalledTimes(2);
  expect(alert()).toBe("");
});
