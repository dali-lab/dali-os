// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeOutCopy } from "~/education/lib/studio-model";
import { WrapUpTab } from "../WrapUpTab";
import { answer, button, courseData, mountCourse, NOW, press, text } from "./fixtures";

const preview = { eligible: ["Ada Lee"], belowThreshold: ["Bo Lee"], issuedTo: ["Cy Lee"], alreadyIssued: 1 };
const show = (over: Record<string, unknown> = {}, offering: Record<string, unknown> = {}, hasEnded = true) => {
  const data = courseData({ closeOutPreview: preview, ...over }, offering);
  return mountCourse(<WrapUpTab data={data} copy={closeOutCopy({ type: data.offering.type, hasEnded, runsUntil: "Jan 27" })} />);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("Close out", () => {
  it("names who gets a certificate before anything is sent", async () => {
    const posts = await show();
    await press(button("Preview who gets one"));
    const dialog = document.body.querySelector('[role="dialog"]')!.textContent!;
    expect(dialog).toContain("Ada Lee");
    expect(dialog).toContain("Bo Lee");
    expect(dialog).toContain("Cy Lee");
    expect(posts).toEqual([]);
  });

  it("asks, then closes out", async () => {
    const posts = await show();
    await press(button("Close out"));
    expect(posts).toEqual([]);
    await answer("Close out");
    expect(posts).toEqual([{ intent: "close-out-offering", allowEarly: "true" }]);
  });

  it("says so when the course isn't finished", async () => {
    await show({}, {}, false);
    await press(button("Close out"));
    expect(text()).toContain("This course runs until Jan 27.");
    expect(button("Close out anyway")).toBeTruthy();
  });

  it("sends only the missing certificates once closed out", async () => {
    const posts = await show({}, { closedOutAt: NOW });
    expect(text()).toContain("1 certificate sent.");
    await press(button("Send missing certificates"));
    expect(text()).toContain("Send 1 missing certificate?");
    await answer("Send");
    expect(posts).toEqual([{ intent: "close-out-offering", allowEarly: "true" }]);
  });

  it("has nothing to send when everyone has theirs", async () => {
    await show({ closeOutPreview: { ...preview, eligible: [] } }, { closedOutAt: NOW });
    expect(button("Send missing certificates")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves certificates out for a workshop", async () => {
    await show({}, { type: "Workshop" });
    expect(button("Preview who gets one")).toBeUndefined();
    expect(text()).not.toMatch(/certificate/i);
  });

  it("asks before reopening", async () => {
    const posts = await show({}, { closedOutAt: NOW });
    await press(button("Reopen"));
    await answer("Reopen");
    expect(posts).toEqual([{ intent: "reopen-offering" }]);
  });
});

describe("Session feedback", () => {
  it("says a form has to be picked, or that nobody has answered yet", async () => {
    await show();
    expect(text()).toContain("No feedback form is picked");
    document.body.innerHTML = "";
    await show({ feedbackBindings: [{ slot: "session-feedback", formId: "f1" }] });
    expect(text()).toContain("No answers for this session yet");
  });
});
