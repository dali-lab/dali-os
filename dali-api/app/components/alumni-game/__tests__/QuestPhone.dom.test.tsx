// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QUEST_FIELDS, type QuestFieldKey, type QuestProfile } from "~/alumni/lib/quest";
import { QuestPhone, type ChatMessage } from "../QuestPhone";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ctx = {
  fullName: "Ada Lovelace",
  emails: ["ada@example.com", "ada@dali.dartmouth.edu"],
  emailOptions: [
    { address: "ada@dali.dartmouth.edu", current: true },
    { address: "ada@example.com", current: false },
  ],
  historyLines: ["20F: Habitat Map (Development member)"],
};

function profileAsking(key: QuestFieldKey): QuestProfile {
  return Object.fromEntries(QUEST_FIELDS.map((f) => [f.key, f.key === key ? null : "x"])) as QuestProfile;
}

let container: HTMLDivElement;
let root: Root;
let posts: Record<string, unknown>[];
let reply: (body: Record<string, unknown>) => unknown;

function Harness({ asking }: { asking: QuestFieldKey }) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ from: "tim", text: "hi" }]);
  return createElement(QuestPhone, {
    profile: profileAsking(asking),
    ctx,
    accepted: true,
    messages,
    appendMessages: (ms: ChatMessage[]) => setMessages((cur) => [...cur, ...ms]),
    onAccepted: () => {},
    onProfileChange: () => {},
    onClose: () => {},
  });
}

function mount(asking: QuestFieldKey) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Harness, { asking })));
}

beforeEach(() => {
  Element.prototype.scrollTo = () => {};
  posts = [];
  reply = () => ({ error: "unexpected" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/places/search")) {
        return Response.json({
          places: [{ geonameId: 5110302, name: "Brooklyn", region: "New York", country: "United States", label: "Brooklyn, New York, United States" }],
        });
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      posts.push(body);
      return Response.json(reply(body));
    }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const buttons = () => [...container.querySelectorAll("button")].map((b) => b.textContent?.trim());
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
const textBox = () => container.querySelector('input[aria-label="Your reply"]');
const hasChoices = () => container.querySelector('[aria-label="Quick replies"]') !== null;

async function click(label: string) {
  await act(async () => {
    button(label).click();
  });
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const okProfile = (extra: Record<string, unknown> = {}) => ({
  ok: true,
  profile: profileAsking("funFact"),
  percent: 50,
  say: "super!",
  ...extra,
});

describe("QuestPhone reply UI", () => {
  it("shows yep and that's not right for the name, with the text box only after the second", async () => {
    mount("name");
    expect(buttons()).toEqual(expect.arrayContaining(["yep", "that's not right"]));
    expect(textBox()).toBeNull();
    await click("that's not right");
    expect(textBox()).not.toBeNull();
    expect(container.textContent).toContain("what should it say?");
    expect(hasChoices()).toBe(false);
  });

  it("posts a name confirmation as a choose intent", async () => {
    reply = () => okProfile();
    mount("name");
    await click("yep");
    expect(posts).toEqual([{ intent: "choose", field: "name", value: { confirmed: true } }]);
    expect(container.textContent).toContain("super!");
  });

  it("offers one reply per address, current first, and a way to type another, with no text box", () => {
    mount("email");
    expect(buttons().filter((b) => b?.includes("@"))).toEqual(["ada@dali.dartmouth.edu", "ada@example.com"]);
    expect(buttons()).toContain("use a different email");
    expect(textBox()).toBeNull();
    expect(button("Skip")).toBeUndefined();
  });

  it("shows a 6-digit code input after code_sent, then confirms the email with the code", async () => {
    reply = (body) =>
      body.intent === "choose"
        ? { ...okProfile({ savedField: null, say: "a code is on its way, type the 6 digits below" }), awaitingCode: "ada@example.com" }
        : okProfile({ savedField: "email" });
    mount("email");
    await click("ada@example.com");
    const code = container.querySelector('input[inputmode="numeric"]') as HTMLInputElement;
    expect(code).not.toBeNull();
    expect(textBox()).toBeNull();
    await type(code, "12ab3456");
    expect(code.value).toBe("123456");
    await click("Send");
    expect(posts.at(-1)).toEqual({ intent: "confirm-email", address: "ada@example.com", code: "123456" });
    expect(container.querySelector('input[inputmode="numeric"]')).toBeNull();
  });

  it("keeps the code input after a wrong code and shows the error", async () => {
    reply = (body) =>
      body.intent === "choose"
        ? { ...okProfile({ say: "code sent" }), awaitingCode: "ada@example.com" }
        : { error: "That code didn't match. Check it and try again." };
    mount("email");
    await click("ada@example.com");
    await type(container.querySelector('input[inputmode="numeric"]') as HTMLInputElement, "000000");
    await click("Send");
    expect(container.querySelector('input[inputmode="numeric"]')).not.toBeNull();
    expect(container.textContent).toContain("That code didn't match");
  });

  it("opens the text box for use a different email", async () => {
    mount("email");
    await click("use a different email");
    expect(textBox()).not.toBeNull();
    expect(hasChoices()).toBe(false);
  });

  it("shows a year list for the class year and posts the picked year", async () => {
    reply = () => okProfile();
    mount("classYear");
    expect(buttons()).toContain("2019");
    expect(textBox()).toBeNull();
    await click("2019");
    expect(posts).toEqual([{ intent: "choose", field: "classYear", value: { year: 2019 } }]);
  });

  it("searches cities and posts the geoname id", async () => {
    reply = () => okProfile();
    mount("currentLocation");
    expect(textBox()).toBeNull();
    vi.useFakeTimers();
    await type(container.querySelector('input[aria-label="Search for a city"]') as HTMLInputElement, "Brook");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    vi.useRealTimers();
    await click("BrooklynNew York, United States");
    expect(posts).toEqual([
      {
        intent: "choose",
        field: "currentLocation",
        value: { geonameId: 5110302, label: "Brooklyn, New York, United States" },
      },
    ]);
  });

  it("asks looks right or something's off for the history, text box after the second", async () => {
    mount("history");
    expect(buttons()).toEqual(expect.arrayContaining(["looks right", "something's off"]));
    expect(textBox()).toBeNull();
    await click("something's off");
    expect(textBox()).not.toBeNull();
  });

  it("walks the roles round with a chip per role, N of M and a skip", async () => {
    const options = [
      { id: "d1", label: "Design" },
      { id: "d2", label: "Development" },
    ];
    const projects = [
      { projectId: "p1", name: "Habitat Map", terms: ["20F"] },
      { projectId: "p2", name: "Hood AR", terms: ["21W"] },
    ];
    reply = (body) => {
      const value = body.value as { action: string };
      if (value.action === "looks-right") {
        return okProfile({ say: "what did you do on Habitat Map?", roles: { projects, options } });
      }
      if (value.action === "role") return okProfile({ say: "what did you do on Hood AR?", roles: { projects: [projects[1]], options } });
      return okProfile({ say: "haha those were good times!" });
    };
    mount("history");
    await click("looks right");
    expect(container.textContent).toContain("1 of 2");
    expect(buttons()).toEqual(expect.arrayContaining(["Design", "Development", "not sure, skip"]));
    expect(textBox()).toBeNull();
    await click("Design");
    expect(posts.at(-1)).toEqual({
      intent: "choose",
      field: "history",
      value: { action: "role", projectId: "p1", domainId: "d1", skipped: [] },
    });
    expect(container.textContent).toContain("2 of 2");
    await click("not sure, skip");
    expect(posts.at(-1)).toEqual({
      intent: "choose",
      field: "history",
      value: { action: "role-skip", projectId: "p2", skipped: [] },
    });
    expect(container.textContent).not.toContain("2 of 2");
  });

  it("lets topics be picked, added and sent with done (n)", async () => {
    reply = () => okProfile();
    mount("askMeAbout");
    expect(button("done (0)").disabled).toBe(true);
    expect(textBox()).toBeNull();
    await click("Grad school");
    await click("Startups");
    await click("+ add your own");
    await type(container.querySelector('input[aria-label="A topic"]') as HTMLInputElement, "Climbing gear");
    await click("Add");
    expect(buttons()).toContain("Climbing gear");
    await click("done (3)");
    expect(posts).toEqual([
      { intent: "choose", field: "askMeAbout", value: { items: ["Grad school", "Startups", "Climbing gear"] } },
    ]);
  });

  it("takes the birthday as one MM/DD/YYYY box and waits for a real full date", async () => {
    reply = () => okProfile();
    mount("birthday");
    const input = container.querySelector('input[aria-label="Birthday"]') as HTMLInputElement;
    const send = () => container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(input.getAttribute("autocomplete")).toBe("bday");
    await type(input, "0605200");
    expect(input.value).toBe("06/05/200");
    expect(send().disabled).toBe(true);
    await type(input, "02292001");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(send().disabled).toBe(true);
    await type(input, "06052001");
    expect(input.value).toBe("06/05/2001");
    await click("Send");
    expect(posts).toEqual([{ intent: "choose", field: "birthday", value: { month: 6, day: 5, year: 2001 } }]);
  });

  it("offers the dietary choices with the text box only after something else", async () => {
    mount("dietaryRestrictions");
    expect(buttons()).toEqual(expect.arrayContaining(["None", "Vegetarian", "Vegan", "Gluten-free", "something else"]));
    expect(textBox()).toBeNull();
    await click("something else");
    expect(textBox()).not.toBeNull();
  });

  it("shows the five open-to choices as on or off rows and sends them with done", async () => {
    reply = () => okProfile();
    mount("openTo");
    expect(container.textContent).toContain("Coffee chats");
    expect(container.textContent).toContain("Speak at a lab event");
    await click("Coffee chatsoff");
    await click("done");
    expect(posts).toEqual([
      {
        intent: "choose",
        field: "openTo",
        value: { coffeeChats: true, resumeReviews: false, partnerReferrals: false, mentoring: false, speaking: false },
      },
    ]);
  });

  it("keeps a plain text box and no quick replies for free-text fields", () => {
    mount("funFact");
    expect(textBox()).not.toBeNull();
    expect(hasChoices()).toBe(false);
  });

  it("still shows Skip beside the choices on an optional field", async () => {
    reply = () => okProfile();
    mount("dietaryRestrictions");
    await click("Skip");
    expect(posts).toEqual([{ intent: "skip", field: "dietaryRestrictions" }]);
  });
});
