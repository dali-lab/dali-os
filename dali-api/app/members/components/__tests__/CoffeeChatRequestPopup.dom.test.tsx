// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { POPUP_SEEN_KEY } from "~/members/lib/coffee-chat";
import { CoffeeChatRequestPopup, type PopupRequest } from "../CoffeeChatRequestPopup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const store = new Map<string, string>();

const request = (id: string, kind: PopupRequest["kind"] = "CoffeeChat"): PopupRequest => ({
  id,
  kind,
  sender: { id: `s-${id}`, name: "Grace Hopper", firstName: "Grace", photoUrl: null, classYear: 2024, role: "Evergreen Developer" },
});

const answers: FormData[] = [];

async function mount(requests: PopupRequest[], sessionKey = "sess1") {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(ToastProvider, null, createElement(CoffeeChatRequestPopup)),
    },
    { path: "/api/coffee-chats/waiting", loader: () => ({ sessionKey, requests }) },
    {
      path: "/coffee-chats/:id",
      action: async ({ request: req }) => {
        const form = await req.formData();
        answers.push(form);
        return { ok: true, email: "grace@dali.example" };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button, a")).find((b) => b.textContent?.trim() === label) as HTMLElement;
const click = async (label: string) => {
  await act(async () => {
    button(label).click();
    await new Promise((r) => setTimeout(r, 20));
  });
};

beforeEach(() => {
  answers.length = 0;
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("CoffeeChatRequestPopup", () => {
  it("shows the sender card and the one-line reason for a waiting coffee chat", async () => {
    await mount([request("i1")]);
    expect(text()).toContain("Grace Hopper");
    expect(text()).toContain("'24, Evergreen Developer");
    expect(text()).toContain("Grace would like a 20 minute call with you, sent because you're open to coffee chats.");
    expect(button("Profile").getAttribute("href")).toBe("/members/s-i1");
    expect(text()).not.toContain("1 of");
  });

  it("uses the resume review line for a resume review", async () => {
    await mount([request("i1", "ResumeReview")]);
    expect(text()).toContain("would like comments on a resume or portfolio, sent because you're open to resume reviews.");
  });

  it("counts several waiting requests", async () => {
    await mount([request("i1"), request("i2")]);
    expect(text()).toContain("1 of 2");
  });

  it("shows nothing when no request is waiting", async () => {
    await mount([]);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("does not show again in the same sign-in, but does in a new one", async () => {
    store.set(POPUP_SEEN_KEY, "sess1");
    await mount([request("i1")], "sess1");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    act(() => root.unmount());
    container.remove();
    await mount([request("i1")], "sess2");
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(store.get(POPUP_SEEN_KEY)).toBe("sess2");
  });

  it("closes on Not now without answering", async () => {
    await mount([request("i1")]);
    await click("Not now");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(answers).toHaveLength(0);
  });

  it("turns Accept into a confirmation with the email and a mail link", async () => {
    await mount([request("i1")]);
    await click("Accept");
    expect(answers[0].get("answer")).toBe("accept");
    expect(text()).toContain("Coffee chat with Grace Hopper");
    expect(text()).toContain("Grace gets a notification that the request was accepted. The next step is an email to set a time.");
    expect(text()).toContain("grace@dali.example");
    expect(button("Email Grace").getAttribute("href")).toBe("mailto:grace@dali.example");
    expect(button("Copy")).toBeTruthy();
    await click("Close");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("opens the reason step on Decline, goes back, and sends the reason", async () => {
    await mount([request("i1")]);
    await click("Decline");
    expect(text()).toContain("Decline Grace's request");
    expect(text()).toContain("Grace is told the request was declined. A reason is optional and goes with it.");
    await click("Back");
    expect(text()).toContain("would like a 20 minute call");
    await click("Decline");
    const box = document.body.querySelector("textarea") as HTMLTextAreaElement;
    expect(box.maxLength).toBe(500);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(box, "Traveling");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Decline");
    expect(answers[0].get("answer")).toBe("decline");
    expect(answers[0].get("reason")).toBe("Traveling");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("moves to the next waiting request after a decline", async () => {
    await mount([request("i1"), request("i2")]);
    await click("Decline");
    await click("Decline");
    expect(text()).toContain("2 of 2");
  });
});
