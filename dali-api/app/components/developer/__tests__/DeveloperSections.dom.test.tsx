// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ApiKeysSection } from "~/components/developer/ApiKeysSection";
import { WebhooksSection } from "~/components/developer/WebhooksSection";
import { DeveloperPanels } from "~/components/developer/DeveloperPanels";
import { EventPicker } from "~/components/developer/EventPicker";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { KeyRowDTO, WebhookRowDTO } from "~/lib/developer-panel.server";

vi.setSystemTime(new Date("2027-01-15T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(ui: ReactElement, action?: (args: { request: Request }) => unknown) {
  const Stub = createRoutesStub([
    {
      path: "*",
      action: action as never,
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

const day = 86_400_000;
const key = (over: Partial<KeyRowDTO>): KeyRowDTO => ({
  id: "k1",
  name: "Standup bot",
  prefix: "dali_pat_7Hq2",
  access: "read",
  status: "active",
  createdAt: "2026-11-12T15:00:00Z",
  expiresAt: new Date(Date.now() + 90 * day).toISOString(),
  lastUsedAt: null,
  ...over,
});

const keysSection = (keys: KeyRowDTO[], limit = 10, serviceAccountPolicy?: string) =>
  createElement(ApiKeysSection, {
    keys,
    action: "/settings/developer",
    termEndsAt: "2027-03-14T12:00:00Z",
    description: "About keys.",
    limit,
    serviceAccountPolicy,
  });

const click = async (el: Element | null | undefined) => {
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const buttonByText = (text: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);

describe("ApiKeysSection", () => {
  it("says there are no keys yet, with a small button to make one", async () => {
    await mount(keysSection([]));
    expect(container.textContent).toContain("No API keys");
    expect(buttonByText("New key")).toBeTruthy();
  });

  it("lists keys with access, use and expiry, and offers Revoke only while active", async () => {
    await mount(
      keysSection([
        key({ id: "a", name: "Task sync", access: "write", expiresAt: new Date(Date.now() + 3 * day).toISOString() }),
        key({ id: "b", name: "Old export", status: "expired", expiresAt: "2026-01-02T12:00:00Z" }),
      ]),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Task sync");
    expect(text).toContain("dali_pat_7Hq2…");
    expect(text).toContain("Read and write");
    expect(text).toContain("Never used");
    expect(text).toContain("Expires in 3 days");
    expect(text).toContain("Expired Jan 2");
    expect(Array.from(container.querySelectorAll("button[aria-label^='Actions for']")).map((b) => b.getAttribute("aria-label"))).toEqual(["Actions for Task sync"]);
  });

  it("folds access and last use into the first column on a phone, so the row menu stays on screen", async () => {
    await mount(keysSection([key({ access: "write" })]));
    const cells = [...container.querySelectorAll("tbody td")];
    expect(cells.map((c) => c.classList.contains("max-sm:hidden"))).toEqual([false, true, true, false]);
    expect(cells[0].querySelector(".sm\\:hidden")?.textContent).toBe("Read and write, never used");
    expect(cells[3].querySelector("button")?.getAttribute("aria-label")).toBe("Actions for Standup bot");
  });

  it("says Never expires on a key with no expiry", async () => {
    await mount(keysSection([key({ expiresAt: null })]));
    expect(container.textContent).toContain("Never expires");
    expect(container.textContent).not.toContain("Expires ");
  });

  it.each([
    ["member_read", "term"],
    ["project", "term"],
    ["public_site", "never"],
  ])("offers 1 year and Never expires for a %s account, defaulting to %s", async (policy, preferred) => {
    await mount(keysSection([], 10, policy));
    await click(buttonByText("New key"));
    const dialog = document.querySelector('[role="dialog"]')!;
    const options = Array.from(dialog.querySelectorAll('select[name="expiry"] option')).map((o) => o.textContent).filter(Boolean);
    expect(options).toEqual(["30 days", "90 days", "End of term (Mar 14)", "1 year", "Never expires"]);
    expect((dialog.querySelector('select[name="expiry"]') as HTMLSelectElement).value).toBe(preferred);
    expect(dialog.textContent).toContain("The responsible member gets a reminder a week before a key expires.");
  });

  it("keeps New key off at the limit and says why", async () => {
    await mount(keysSection([key({ id: "a" }), key({ id: "b" })], 2));
    expect(buttonByText("New key")!.getAttribute("aria-disabled")).toBe("true");
    await click(buttonByText("New key"));
    expect(document.body.textContent).not.toContain("Create an API key");
    expect(container.textContent).toContain("At most 2 keys can be active at once.");
  });

  it("opens the create dialog with read picked and the term expiry offered", async () => {
    await mount(keysSection([]));
    await click(buttonByText("New key"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Create an API key");
    expect((dialog.querySelector('input[name="access"][value="read"]') as HTMLInputElement).checked).toBe(true);
    expect((dialog.querySelector('select[name="expiry"]') as HTMLSelectElement).value).toBe("90d");
    const options = Array.from(dialog.querySelectorAll('select[name="expiry"] option')).map((o) => o.textContent).filter(Boolean);
    expect(options).toEqual(["30 days", "90 days", "End of term (Mar 14)"]);
  });

  it("shows the key once after creating it, with a curl example that never contains it", async () => {
    const seen: FormData[] = [];
    await mount(keysSection([]), async ({ request }) => {
      seen.push(await request.formData());
      return { createdKey: { name: "Standup bot", raw: "dali_pat_SECRETVALUE" } };
    });
    await click(buttonByText("New key"));
    const name = document.querySelector('input[name="name"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(name, "Standup bot");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      (document.querySelector('[role="dialog"] form') as HTMLFormElement).requestSubmit();
    });
    await act(async () => {});
    expect(seen[0]!.get("intent")).toBe("create-key");
    expect(seen[0]!.get("name")).toBe("Standup bot");
    expect(seen[0]!.get("access")).toBe("read");
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Copy your key");
    expect(dialog.textContent).toContain("dali_pat_SECRETVALUE");
    expect(dialog.querySelector("pre")?.textContent).not.toContain("SECRETVALUE");
    expect(dialog.querySelector('a[href="/docs/building/api-keys"]')).toBeTruthy();
    await click(buttonByText("Done"));
    expect(document.body.textContent).not.toContain("dali_pat_SECRETVALUE");
  });

  it("shows the server's reason inside the dialog when creating fails", async () => {
    await mount(keysSection([]), async () => Response.json({ error: "At most 10 keys can be active at once. Revoke one first." }, { status: 409 }));
    await click(buttonByText("New key"));
    (document.querySelector('input[name="name"]') as HTMLInputElement).value = "x";
    await act(async () => {
      (document.querySelector('[role="dialog"] form') as HTMLFormElement).requestSubmit();
    });
    await act(async () => {});
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("At most 10 keys can be active at once. Revoke one first.");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Create an API key");
  });
});

const hook = (over: Partial<WebhookRowDTO>): WebhookRowDTO => ({
  id: "w1",
  name: "Board to Slack",
  url: "https://hooks.example.dev/dali/board",
  eventLabels: ["Task status changed", "Task created"],
  disabled: false,
  disabledReason: null,
  disabledAt: null,
  consecutiveFailures: 0,
  lastDeliveryAt: null,
  ...over,
});

const hooksSection = (webhooks: WebhookRowDTO[], configured = true) =>
  createElement(WebhooksSection, {
    webhooks,
    action: "/settings/developer",
    groups: [{ area: "projects", label: "Projects and tasks", events: [{ type: "task.status.changed", label: "Task status changed" }] }],
    configured,
    limit: 10,
  });

describe("WebhooksSection", () => {
  it("shows the empty state", async () => {
    await mount(hooksSection([]));
    expect(container.textContent).toContain("No webhooks");
    expect(buttonByText("New webhook")).toBeTruthy();
  });

  it("links each webhook to its page and says when one is turned off", async () => {
    await mount(
      hooksSection([
        hook({}),
        hook({ id: "w2", name: "Sheet", disabled: true, disabledReason: "failures", disabledAt: "2026-12-02T15:00:00Z", consecutiveFailures: 20 }),
      ]),
    );
    const links = Array.from(container.querySelectorAll("tbody a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/settings/developer/webhooks/w1", "/settings/developer/webhooks/w2"]);
    expect(links[0]!.textContent).toBe("hooks.example.dev/dali/boardBoard to Slack: Task status changed, Task created");
    expect(container.textContent).toContain("Live");
    expect(container.textContent).toContain("Turned off");
    expect(container.textContent).toContain("Stopped Dec 2 after 20 failed deliveries");
  });

  it("warns and blocks adding when webhooks aren't set up on the server", async () => {
    await mount(hooksSection([], false));
    await click(buttonByText("New webhook"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("aren't set up on this server");
    expect((Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Add webhook") as HTMLButtonElement).disabled).toBe(true);
  });

  it("anchors the add dialog to the top so a long event list stays scrollable", async () => {
    await mount(hooksSection([]));
    await click(buttonByText("New webhook"));
    const overlay = document.querySelector('[role="dialog"]')!.closest(".os-modal-overlay")!;
    expect(overlay.className).toContain("items-start");
  });

  it("needs an event before Add webhook is enabled", async () => {
    await mount(hooksSection([]));
    await click(buttonByText("New webhook"));
    const dialog = document.querySelector('[role="dialog"]')!;
    const submit = () => Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Add webhook") as HTMLButtonElement;
    expect(submit().disabled).toBe(true);
    await click(Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.includes("Projects and tasks")));
    await click(dialog.querySelector('input[type="checkbox"]'));
    expect(submit().disabled).toBe(false);
    expect(dialog.querySelector('input[name="eventTypes"]')?.getAttribute("value")).toBe("task.status.changed");
  });
});

describe("EventPicker", () => {
  const groups = [
    {
      area: "projects" as const,
      label: "Projects and tasks",
      events: [
        { type: "task.created", label: "Task created" },
        { type: "task.status.changed", label: "Task status changed" },
      ],
    },
    { area: "forms" as const, label: "Forms", events: [{ type: "form.response.submitted", label: "Form response submitted" }] },
  ];

  it("counts what is chosen per group, opens groups that have a choice, and submits each as eventTypes", async () => {
    const onChange = vi.fn();
    await mount(createElement(EventPicker, { groups, value: ["task.created"], onChange }));
    expect(container.textContent).toContain("1 chosen");
    expect(container.textContent).toContain("1 of 2");
    expect(container.textContent).toContain("0 of 1");
    expect(container.textContent).toContain("Task status changed");
    expect(container.textContent).not.toContain("Form response submitted");
    expect(container.querySelector('input[type="hidden"][name="eventTypes"]')?.getAttribute("value")).toBe("task.created");
    await click(container.querySelectorAll('input[type="checkbox"]')[1]);
    expect(onChange).toHaveBeenCalledWith(["task.created", "task.status.changed"]);
  });
});

describe("DeveloperPanels", () => {
  it("links to the developer docs once, above both sections", async () => {
    const panel = { keys: [], webhooks: [], eventGroups: [], webhooksConfigured: true, termEndsAt: null, limits: { keys: 10, webhooks: 10 } };
    await mount(createElement(DeveloperPanels, { panel, action: "/settings/developer", keysDescription: "About keys." }));
    expect(Array.from(container.querySelectorAll("a")).map((a) => [a.textContent?.trim(), a.getAttribute("href")])).toEqual([["Developer docs", "/docs/building/overview"]]);
    expect(Array.from(container.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["API keys", "Webhooks"]);
  });
});
