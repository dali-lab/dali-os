// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { LinkFlyOrgDialog } from "../LinkFlyOrgDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const projects = [
  { projectId: "p1", name: "Ultrasound Education", flyOrgSlug: null },
  { projectId: "p2", name: "Work Health", flyOrgSlug: "dali-lab-48" },
  { projectId: "p3", name: "DALI OS", flyOrgSlug: null },
];

let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
let posted: Record<string, unknown>[] = [];
let reply: Record<string, unknown> = { ok: true, apps: 2, wholeOrg: true };

async function mount() {
  const Stub = createRoutesStub([
    {
      path: "/",
      loader: () => null,
      Component: () => createElement(LinkFlyOrgDialog, { open: true, onClose, projects }),
    },
    {
      path: "/api/infra/fly-org",
      action: async ({ request }) => {
        posted.push(await request.json());
        return reply;
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/"] }))));
  await act(async () => {});
}

const inputs = () => document.body.querySelectorAll<HTMLInputElement>("form input");
const submitButton = () => document.body.querySelector<HTMLButtonElement>("button[type='submit']")!;

async function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function fill(org: string, token: string) {
  const [orgInput, tokenInput] = inputs();
  await type(orgInput, org);
  await type(tokenInput, token);
}

beforeEach(() => {
  posted = [];
  reply = { ok: true, apps: 2, wholeOrg: true };
  onClose.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("LinkFlyOrgDialog", () => {
  it("keeps Save disabled until there's a valid org and a token", async () => {
    await mount();
    expect(submitButton().disabled).toBe(true);
    await fill("Not A Slug!", "FlyV1 x");
    expect(submitButton().disabled).toBe(true);
    await fill("ultrasound", "");
    expect(submitButton().disabled).toBe(true);
    await fill("ultrasound", "FlyV1 x");
    expect(submitButton().disabled).toBe(false);
  });

  it("picks the project whose name matches the org and links it", async () => {
    await mount();
    await fill("ultrasound-education", "FlyV1 x");
    expect(submitButton().textContent).toBe("Link");
    await act(async () => document.body.querySelector<HTMLFormElement>("form")!.requestSubmit());
    await act(async () => {});
    expect(posted).toEqual([{ orgSlug: "ultrasound-education", token: "FlyV1 x", projectId: "p1" }]);
    expect(document.body.textContent).toContain("Linked ultrasound-education to Ultrasound Education, 2 apps");
    expect(onClose).toHaveBeenCalled();
  });

  it("only saves the token when no project matches", async () => {
    await mount();
    await fill("dali-lab-99", "FlyV1 x");
    expect(submitButton().textContent).toBe("Save token");
    await act(async () => document.body.querySelector<HTMLFormElement>("form")!.requestSubmit());
    await act(async () => {});
    expect(posted).toEqual([{ orgSlug: "dali-lab-99", token: "FlyV1 x" }]);
    expect(document.body.textContent).toContain("Saved the token for dali-lab-99, 2 apps");
  });

  it("never matches a project already linked to another org", async () => {
    await mount();
    await fill("work-health", "FlyV1 x");
    expect(submitButton().textContent).toBe("Save token");
  });

  it("shows the server's message and stays open when the token is refused", async () => {
    reply = { error: "Fly didn't accept this token for ultrasound. It needs to be an org token for that org." };
    await mount();
    await fill("ultrasound", "FlyV1 bad");
    await act(async () => document.body.querySelector<HTMLFormElement>("form")!.requestSubmit());
    await act(async () => {});
    expect(document.body.textContent).toContain("Fly didn't accept this token for ultrasound.");
    expect(onClose).not.toHaveBeenCalled();
  });
});
