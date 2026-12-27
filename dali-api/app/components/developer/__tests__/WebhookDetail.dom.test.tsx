// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useLoaderData } from "react-router";
import { ApiKeysSection } from "~/components/developer/ApiKeysSection";
import { WebhookDetail } from "~/components/developer/WebhookDetail";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { loadWebhookDetail } from "~/lib/webhook-detail.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Detail = Awaited<ReturnType<typeof loadWebhookDetail>>;

let container: HTMLDivElement;
let root: Root;
const submitted: FormData[] = [];

async function mount(ui: ReturnType<typeof createElement>, result: unknown = { updated: true }) {
  submitted.length = 0;
  const Stub = createRoutesStub([
    {
      path: "*",
      action: async ({ request }: { request: Request }) => {
        submitted.push(await request.formData());
        return result as never;
      },
      Component: () => createElement(ToastProvider, null, createElement(DialogProvider, null, ui)),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const click = async (el: Element | null | undefined) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
  await act(async () => {});
};
const button = (text: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);

const detail = (over: Partial<Detail> = {}): Detail => ({
  webhook: {
    id: "w1",
    name: "Board to Slack",
    url: "https://hooks.example.dev/dali/board",
    eventTypes: ["task.created"],
    createdAt: "2026-11-20T15:00:00Z",
    disabled: false,
    disabledReason: null,
    disabledAt: null,
    consecutiveFailures: 0,
  },
  ownedByServiceAccount: false,
  deliveries: [
    {
      id: "d1",
      status: "delivered",
      attempts: 1,
      lastStatusCode: 200,
      lastError: null,
      durationMs: 20,
      createdAt: "2026-12-04T10:00:00Z",
      deliveredAt: "2026-12-04T10:00:01Z",
      eventType: "task.created",
      eventLabel: "Task created",
      entityType: "Task",
      entityId: "tsk_3m1q",
      data: { projectId: "prj_9x4c" },
    },
    {
      id: "d2",
      status: "gave_up",
      attempts: 5,
      lastStatusCode: 503,
      lastError: "Service unavailable",
      durationMs: null,
      createdAt: "2026-12-04T09:00:00Z",
      deliveredAt: null,
      eventType: "task.created",
      eventLabel: "Task created",
      entityType: "Task",
      entityId: "tsk_7d0a",
      data: {},
    },
  ],
  counts: { total: 1284, failed: 3 },
  eventGroups: [
    {
      area: "projects",
      label: "Projects and tasks",
      events: [
        { type: "task.created", label: "Task created" },
        { type: "task.status.changed", label: "Task status changed" },
      ],
    },
  ],
  configured: true,
  ...over,
});

describe("WebhookDetail", () => {
  it("shows the header, URL, a masked secret and the deliveries", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }));
    const text = container.textContent ?? "";
    expect(container.querySelector("h1")!.textContent).toBe("Board to SlackLive");
    expect(text).toContain("1,284 deliveries in the last 30 days, 3 failed");
    expect((container.querySelector('input[name="url"]') as HTMLInputElement).value).toBe("https://hooks.example.dev/dali/board");
    expect(text).toContain("whsec_••••");
    expect(text).toContain("tsk_3m1q");
    expect(text).toContain("Gave up after 5 tries");
    expect(Array.from(container.querySelectorAll("button")).filter((b) => b.textContent === "Retry")).toHaveLength(1);
  });

  it("reveals the secret in a dialog after asking the server", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }), { secret: "whsec_REVEALED", rotated: false });
    await click(button("Reveal"));
    expect(submitted[0]!.get("intent")).toBe("reveal");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("whsec_REVEALED");
    await click(button("Done"));
    expect(document.body.textContent).not.toContain("whsec_REVEALED");
  });

  it("asks before rotating and sends nothing if declined", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }));
    await click(button("Rotate"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Rotate the signing secret?");
    await click(button("Cancel"));
    expect(submitted).toHaveLength(0);
  });

  it("offers Save events only after the picks change, and posts every chosen event", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }));
    expect(button("Save events")).toBeUndefined();
    await click(container.querySelectorAll('input[type="checkbox"]')[1]);
    await click(button("Save events"));
    expect(submitted[0]!.get("intent")).toBe("update-events");
    expect(submitted[0]!.getAll("eventTypes")).toEqual(["task.created", "task.status.changed"]);
  });

  it("keeps unsaved picks when another action reloads the page", async () => {
    const Page = () => createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(WebhookDetail, { detail: useLoaderData() as Detail })));
    const Stub = createRoutesStub([
      { path: "/", HydrateFallback: () => null, loader: () => detail(), action: () => ({ tested: true }), Component: Page },
    ]);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await settle();
    await click(container.querySelectorAll('input[type="checkbox"]')[1]);
    await click(button("Send test event"));
    await settle();
    expect(document.body.textContent).toContain("Test event sent");
    expect(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]!.checked).toBe(true);
    expect(button("Save events")).toBeDefined();
  });

  it("sends a test event, and turns a webhook off or back on", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }), { tested: true });
    await click(button("Send test event"));
    await click(button("Turn off"));
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Turn off");
    await click(button("Cancel"));
    expect(submitted.map((f) => f.get("intent"))).toEqual(["test"]);
    await click(button("Turn off"));
    await click([...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Turn off"));
    expect(submitted.map((f) => f.get("intent"))).toEqual(["test", "disable"]);
  });

  it("a turned-off webhook says why, can't take a test event, and turns back on", async () => {
    const off = detail().webhook;
    await mount(
      createElement(WebhookDetail, {
        detail: detail({ webhook: { ...off, disabled: true, disabledReason: "failures", disabledAt: "2026-12-02T15:00:00Z", consecutiveFailures: 20 } }),
      }),
    );
    expect(container.textContent).toContain("Stopped Dec 2 after 20 failed deliveries");
    expect((button("Send test event") as HTMLButtonElement).disabled).toBe(true);
    await click(button("Turn on"));
    expect(submitted[0]!.get("intent")).toBe("enable");
  });

  it("retries a failed delivery by id and shows a delivery's event data", async () => {
    await mount(createElement(WebhookDetail, { detail: detail() }), { retried: true });
    await click(button("Retry"));
    expect(submitted[0]!.get("intent")).toBe("retry");
    expect(submitted[0]!.get("deliveryId")).toBe("d2");
    await click(Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "View"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("prj_9x4c");
  });

  it("explains when webhooks aren't set up and blocks reveal and rotate", async () => {
    await mount(createElement(WebhookDetail, { detail: detail({ configured: false }) }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("aren't set up on this server");
    expect((button("Reveal") as HTMLButtonElement).disabled).toBe(true);
    expect((button("Rotate") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("revoking a key", () => {
  it("asks first, then posts the key id", async () => {
    await mount(
      createElement(ApiKeysSection, {
        keys: [
          {
            id: "k1",
            name: "Standup bot",
            prefix: "dali_pat_7Hq2",
            access: "read",
            status: "active",
            createdAt: "2026-11-12T15:00:00Z",
            expiresAt: "2027-03-14T12:00:00Z",
            lastUsedAt: null,
          },
        ],
        action: "/settings/developer",
        termEndsAt: null,
        description: "x",
        limit: 10,
      }),
      { revoked: true },
    );
    await click(container.querySelector("button[aria-label='Actions for Standup bot']"));
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((i) => i.textContent === "Revoke"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Revoke Standup bot?");
    expect(submitted).toHaveLength(0);
    await click(Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Revoke"));
    expect(submitted[0]!.get("intent")).toBe("revoke-key");
    expect(submitted[0]!.get("keyId")).toBe("k1");
  });
});
