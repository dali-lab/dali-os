// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ToastProvider } from "~/components/ui/toast";
import { SendInvitesDialog, defaultBatchName, inviteSummary } from "../SendInvitesDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IDS = Array.from({ length: 250 }, (_, i) => `u${i}`);
const PREVIEW = { eligible: 250, personal: 200, dartmouthOnly: 50, noAddress: 0, alreadyInvited: 0, toSend: 200, skippedNotInvitable: 0, subject: "Join DALI OS", bodyText: "Hi Ada" };

let container: HTMLDivElement;
let root: Root;
let calls: Record<string, unknown>[];
const onClose = vi.fn();
const onDone = vi.fn();

function stubFetch(failOnSend?: number) {
  let sends = 0;
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      calls.push(body);
      if (body.intent === "preview") return { ok: true, json: async () => PREVIEW };
      sends += 1;
      if (failOnSend === sends) return { ok: false, json: async () => ({ error: "Outbox is down" }) };
      return { ok: true, json: async () => ({ queued: (body.userIds as string[]).length, noAddress: 0, dartmouthOnlySkipped: 0, alreadyInvited: 0, notInvitable: 0 }) };
    }),
  );
}

async function render() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <ToastProvider>
        <SendInvitesDialog userIds={IDS} onClose={onClose} onDone={onDone} />
      </ToastProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });
}

const sendButton = () => [...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Send "))!;
const sendCalls = () => calls.filter((c) => c.intent === "send");

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("SendInvitesDialog", () => {
  it("shows the split counts, the template preview and the send count", async () => {
    stubFetch();
    await render();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("250 alumni in view");
    expect(dialog.textContent).toContain("Personal addresses200");
    expect(dialog.textContent).toContain("Dartmouth addresses only50");
    expect(dialog.textContent).toContain("Join DALI OS");
    expect(sendButton().textContent).toBe("Send 200 invites");
  });

  it("starts with the Dartmouth-only switch off and previews with it off", async () => {
    stubFetch();
    await render();
    expect((document.querySelector("input[role=switch]") as HTMLInputElement).checked).toBe(false);
    expect(calls[0]).toMatchObject({ intent: "preview", includeDartmouthOnly: false, batch: defaultBatchName() });
  });

  it("sends in chunks of 100 and finishes with one summary", async () => {
    stubFetch();
    await render();
    await act(async () => sendButton().dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(sendCalls().map((c) => (c.userIds as string[]).length)).toEqual([100, 100, 50]);
    expect(sendCalls().every((c) => c.includeDartmouthOnly === false)).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stops at a failed chunk, keeps the dialog open and says how many were already queued", async () => {
    stubFetch(2);
    await render();
    await act(async () => sendButton().dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(sendCalls()).toHaveLength(2);
    expect(onClose).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[role=alert]")!.textContent).toContain("Outbox is down");
    expect(document.querySelector("[role=alert]")!.textContent).toContain("100 invites were queued");
  });
});

describe("helpers", () => {
  it("names the default batch by year and month", () => {
    expect(defaultBatchName(new Date("2026-11-30T12:00:00Z"))).toBe("2026-11");
  });

  it("summarizes what was queued and skipped", () => {
    expect(inviteSummary({ queued: 3, noAddress: 0, dartmouthOnlySkipped: 0, alreadyInvited: 0, notInvitable: 0 })).toBe("Queued 3 invites.");
    expect(inviteSummary({ queued: 1, noAddress: 1, dartmouthOnlySkipped: 2, alreadyInvited: 0, notInvitable: 1 })).toBe("Queued 1 invite. 4 skipped.");
  });
});
