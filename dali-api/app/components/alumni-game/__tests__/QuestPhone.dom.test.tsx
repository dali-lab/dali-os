// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { questFieldsFor, type QuestFieldKey, type QuestProfile, type QuestionContext } from "~/alumni/lib/quest";
const ALUMNI = questFieldsFor(false);

import { QuestPhone, type ChatMessage } from "../QuestPhone";
import { QUEST_CHOICE_ARM_MS } from "../QuestChoices";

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
  return Object.fromEntries(ALUMNI.map((f) => [f.key, f.key === key ? null : "x"])) as QuestProfile;
}

let container: HTMLDivElement;
let root: Root;
let posts: Record<string, unknown>[];
let reply: (body: Record<string, unknown>) => unknown;

function Harness({ asking, context = ctx }: { asking: QuestFieldKey; context?: QuestionContext }) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ from: "tim", text: "hi" }]);
  return createElement(QuestPhone, {
    userId: "u1",
    profile: profileAsking(asking),
    ctx: context,
    accepted: true,
    messages,
    appendMessages: (ms: ChatMessage[]) => setMessages((cur) => [...cur, ...ms]),
    onAccepted: () => {},
    onProfileChange: () => {},
    onClose: () => {},
  });
}

let setPhoneOpen: (open: boolean) => void = () => {};

function LiftedHarness({ asking, context }: { asking: QuestFieldKey; context: QuestionContext }) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ from: "tim", text: "hi" }]);
  const [open, setOpen] = useState(true);
  const [rolesRound, setRolesRound] = useState(context.rolesRound ?? null);
  const [pendingEmailCode, setPendingEmailCode] = useState(context.pendingEmailCode ?? null);
  setPhoneOpen = setOpen;
  if (!open) return null;
  return createElement(QuestPhone, {
    userId: "u1",
    profile: profileAsking(asking),
    ctx: { ...context, rolesRound, pendingEmailCode },
    accepted: true,
    messages,
    appendMessages: (ms: ChatMessage[]) => setMessages((cur) => [...cur, ...ms]),
    onAccepted: () => {},
    onProfileChange: () => {},
    onRoundChange: setRolesRound,
    onAwaitingCodeChange: setPendingEmailCode,
    onClose: () => {},
  });
}

function mountLifted(asking: QuestFieldKey, context: QuestionContext) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(LiftedHarness, { asking, context })));
  arm();
}

function reopenPhone() {
  act(() => setPhoneOpen(false));
  act(() => setPhoneOpen(true));
  arm();
}

function mount(asking: QuestFieldKey, context?: QuestionContext, settle = true) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Harness, { asking, context })));
  if (settle) arm();
}

function arm() {
  act(() => {
    vi.advanceTimersByTime(QUEST_CHOICE_ARM_MS);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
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
  vi.useRealTimers();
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
  arm();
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

  it("opens on the code box when a code is still waiting, after a reload", () => {
    mount("email", { ...ctx, pendingEmailCode: "ada@new.com" });
    expect(container.querySelector('input[aria-label="Code sent to ada@new.com"]')).not.toBeNull();
  });

  it("ignores a waiting code once the email question is done", () => {
    mount("funFact", { ...ctx, pendingEmailCode: "ada@new.com" });
    expect(container.querySelector('input[inputmode="numeric"]')).toBeNull();
  });

  it("keeps the code box after the phone is closed and opened again", async () => {
    reply = () => ({ ...okProfile({ savedField: null, say: "code sent" }), awaitingCode: "ada@example.com" });
    mountLifted("email", ctx);
    await click("ada@example.com");
    reopenPhone();
    expect(container.querySelector('input[aria-label="Code sent to ada@example.com"]')).not.toBeNull();
  });

  it("sends a new code to the same address, typed or on file", async () => {
    reply = () => ({ ...okProfile({ savedField: null, say: "a new code is on its way" }), awaitingCode: "ada@new.com" });
    mount("email", { ...ctx, pendingEmailCode: "ada@new.com" });
    await click("send a new code");
    expect(posts.at(-1)).toMatchObject({ intent: "answer", field: "email", value: "ada@new.com" });
    expect(container.querySelector('input[aria-label="Code sent to ada@new.com"]')).not.toBeNull();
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
    await type(container.querySelector('input[aria-label="Search for a city"]') as HTMLInputElement, "Brook");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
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

  const roleOptions = [
    { id: "d1", label: "Design" },
    { id: "d2", label: "Development" },
    { id: "d3", label: "Product" },
  ];
  const projects = [
    { projectId: "p1", name: "Habitat Map", terms: ["20F"] },
    { projectId: "p2", name: "Hood AR", terms: ["21W"] },
  ];
  const overall = {
    phase: "overall" as const,
    options: roleOptions,
    selected: ["d1"],
    fixed: ["d1"],
    core: true,
    projects,
  };
  const project = (left: typeof projects) => ({
    phase: "project" as const,
    options: roleOptions.slice(0, 2),
    allOptions: roleOptions,
    selected: ["d1", "d2"],
    core: true,
    projects: left,
    total: 2,
  });

  it("asks the overall roles after looks right, with Core fixed and roles on record already picked", async () => {
    reply = () => okProfile({ say: "which roles did you have at DALI?", rolesRound: overall });
    mount("history");
    await click("looks right");
    expect(posts.at(-1)).toEqual({ intent: "choose", field: "history", value: { action: "looks-right" } });
    expect(button("Core").disabled).toBe(true);
    expect(button("Design").getAttribute("aria-pressed")).toBe("true");
    expect(button("Design").disabled).toBe(true);
    await click("Development");
    await click("done (2)");
    expect(posts.at(-1)).toEqual({
      intent: "choose",
      field: "history",
      value: { action: "roles-overall", domainIds: ["d1", "d2"] },
    });
  });

  it("then asks each project with only the picked roles, N of M, not sure and something else", async () => {
    reply = (body) => {
      const action = (body.value as { action: string }).action;
      if (action === "roles-overall") return okProfile({ say: "what did you do on Habitat Map?", rolesRound: project(projects) });
      if (action === "role") return okProfile({ say: "what did you do on Hood AR?", rolesRound: project([projects[1]]) });
      return okProfile({ say: "haha those were good times!", rolesRound: null });
    };
    mount("history", { ...ctx, rolesRound: overall });
    await click("done (1)");
    expect(container.textContent).toContain("1 of 2");
    expect(container.textContent).toContain("Roles 1 of 2");
    expect(buttons()).toEqual(expect.arrayContaining(["Design", "Development", "not sure, skip", "something else"]));
    expect(buttons()).not.toContain("Product");
    await click("something else");
    expect(buttons()).toContain("Product");
    await click("Design");
    expect(posts.at(-1)).toEqual({
      intent: "choose",
      field: "history",
      value: { action: "role", projectId: "p1", domainId: "d1" },
    });
    expect(container.textContent).toContain("2 of 2");
    await click("not sure, skip");
    expect(posts.at(-1)).toEqual({
      intent: "choose",
      field: "history",
      value: { action: "role-skip", projectId: "p2" },
    });
    expect(container.textContent).not.toContain("2 of 2");
  });

  it("keeps the next project question after the phone is closed and opened again", async () => {
    reply = () => okProfile({ say: "what did you do on Habitat Map?", rolesRound: project(projects) });
    mountLifted("history", { ...ctx, rolesRound: overall });
    await click("done (1)");
    expect(container.textContent).toContain("Roles 1 of 2");
    reopenPhone();
    expect(container.textContent).toContain("Roles 1 of 2");
    expect(buttons()).not.toContain("done (1)");
  });

  it("after a reload shows the pending project question's replies, not the history buttons", () => {
    mount("history", { ...ctx, rolesRound: project([projects[1]]) });
    expect(container.textContent).toContain("2 of 2");
    expect(buttons()).toEqual(expect.arrayContaining(["Design", "not sure, skip"]));
    expect(buttons()).not.toContain("looks right");
  });

  it("shows yep with the year on record, and the year list after that's not right", async () => {
    reply = () => okProfile();
    mount("classYear", { ...ctx, record: { classYear: "2022" } });
    expect(buttons()).toEqual(expect.arrayContaining(["yep, 2022", "that's not right"]));
    expect(buttons()).not.toContain("2019");
    await click("yep, 2022");
    expect(posts).toEqual([{ intent: "choose", field: "classYear", value: { confirm: true } }]);
    await click("that's not right").catch(() => {});
  });

  it("opens the year list from that's not right", async () => {
    mount("classYear", { ...ctx, record: { classYear: "2022" } });
    await click("that's not right");
    expect(buttons()).toContain("2019");
  });

  it("offers a confirm for a free text field only when the record has a value", async () => {
    reply = () => okProfile();
    mount("funFact", { ...ctx, record: { funFact: "Builds synths" } });
    await click("yep, Builds synths");
    expect(posts).toEqual([{ intent: "choose", field: "funFact", value: { confirm: true } }]);
  });

  it("types instead when that's not right is chosen on a free text field", async () => {
    mount("funFact", { ...ctx, record: { funFact: "Builds synths" } });
    await click("that's not right");
    expect(textBox()).not.toBeNull();
  });

  it("goes straight to the city search when based in has no geoname", () => {
    mount("currentLocation", { ...ctx, record: { currentLocation: "Brooklyn" }, placeOnRecord: false });
    expect(buttons()).not.toContain("yep, Brooklyn");
    expect(container.querySelector('input[aria-label="Search for a city"]')).not.toBeNull();
  });

  it("offers a city search for the hometown and posts the picked label", async () => {
    reply = () => okProfile();
    mount("hometown");
    await type(container.querySelector('input[aria-label="Search for your hometown"]') as HTMLInputElement, "Brook");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await click("BrooklynNew York, United States");
    expect(posts).toEqual([{ intent: "choose", field: "hometown", value: { label: "Brooklyn, New York, United States" } }]);
  });

  it("labels progress as questions answered, not a percentage", () => {
    mount("funFact");
    expect(container.textContent).toMatch(new RegExp(`Questions \\d+ of ${ALUMNI.length}`));
    expect(container.textContent).not.toContain("Profile ");
  });

  it("sets autocomplete off on the reply box so a password manager stays out", () => {
    mount("funFact");
    expect((textBox() as HTMLInputElement).autocomplete).toBe("off");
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

  it("takes the birthday as one MM/DD/YYYY box and sends only a real full date", async () => {
    reply = () => okProfile();
    mount("birthday");
    const input = container.querySelector('input[aria-label="Birthday"]') as HTMLInputElement;
    const send = () => container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(input.getAttribute("autocomplete")).toBe("bday");
    await type(input, "0605200");
    expect(input.value).toBe("06/05/200");
    await type(input, "02292001");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await type(input, "06052001");
    expect(input.value).toBe("06/05/2001");
    await click("Send");
    expect(posts).toEqual([{ intent: "choose", field: "birthday", value: { month: 6, day: 5, year: 2001 } }]);
  });

  it("has Tim ask again and keeps the birthday question open when the date is not real", async () => {
    mount("birthday");
    const input = container.querySelector('input[aria-label="Birthday"]') as HTMLInputElement;
    await type(input, "02292001");
    await click("Send");
    expect(posts).toEqual([]);
    expect(container.textContent).toContain("hmm, that date doesn't look right.  MM/DD/YYYY works, like 04/18/2001");
    expect(container.querySelector('input[aria-label="Birthday"]')).not.toBeNull();
  });

  it("ignores a click on a newly shown set of replies until it has settled", async () => {
    mount("classYear", { ...ctx, record: { classYear: "2020" } }, false);
    expect(button("that's not right").disabled).toBe(true);
    await act(async () => {
      button("that's not right").click();
    });
    expect(container.querySelector('input[aria-label="Search for a city"]')).toBeNull();
    expect(posts).toEqual([]);
    arm();
    expect(button("that's not right").disabled).toBe(false);
    await click("that's not right");
    expect(buttons()).not.toContain("that's not right");
  });

  it("echoes the confirm button text in the reply bubble", async () => {
    reply = () => okProfile();
    mount("classYear", { ...ctx, record: { classYear: "2020" } });
    await click("yep, 2020");
    expect(container.querySelectorAll('.ag-msg[data-from="you"]')[0]?.textContent).toBe("yep, 2020");
  });

  it("offers the dietary choices as chips, with the text box only after something else", async () => {
    mount("dietaryRestrictions");
    expect(buttons()).toEqual(expect.arrayContaining(["None", "Vegetarian", "Vegan", "Gluten-free", "something else"]));
    expect(textBox()).toBeNull();
    await click("something else");
    expect(container.querySelector('input[aria-label="Something else"]')).not.toBeNull();
  });

  it("sends several dietary chips with done (n)", async () => {
    reply = () => okProfile();
    mount("dietaryRestrictions");
    await click("Vegan");
    await click("Gluten-free");
    await click("done (2)");
    expect(posts.at(-1)).toEqual({ intent: "choose", field: "dietaryRestrictions", value: { items: ["Vegan", "Gluten-free"] } });
  });

  it("clears the other dietary chips when None is chosen", async () => {
    mount("dietaryRestrictions");
    await click("Vegan");
    await click("None");
    expect(button("Vegan").getAttribute("aria-pressed")).toBe("false");
    expect(button("None").getAttribute("aria-pressed")).toBe("true");
  });

  it("starts open to from what is saved and offers no partner referrals", async () => {
    reply = () => okProfile();
    mount("openTo", { ...ctx, openTo: { coffeeChats: true, resumeReviews: false, mentoring: true, speaking: false } });
    expect(container.textContent).not.toContain("Partner referrals");
    expect(container.textContent).toContain("Coffee chatson");
    expect(container.textContent).toContain("Mentor a projecton");
    await click("Speak at a lab eventoff");
    await click("done");
    expect(posts).toEqual([
      {
        intent: "choose",
        field: "openTo",
        value: { coffeeChats: true, resumeReviews: false, mentoring: true, speaking: true },
      },
    ]);
  });

  it("labels the open-to button none for now until something is on", async () => {
    reply = () => okProfile();
    mount("openTo", { ...ctx, openTo: { coffeeChats: false, resumeReviews: false, mentoring: false, speaking: false } });
    expect(button("none for now")).toBeTruthy();
    await click("Coffee chatsoff");
    expect(button("done")).toBeTruthy();
    expect(button("none for now")).toBeFalsy();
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

describe("resume import inside the chat", () => {
  const job = (company: string, over: Record<string, unknown> = {}) => ({
    key: company,
    company,
    position: "Designer",
    description: null,
    location: null,
    workMode: null,
    startMonth: "",
    startYear: null,
    endMonth: "",
    endYear: null,
    current: true,
    ...over,
  });

  async function attach(name = "cv.pdf") {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["%PDF-1.7"], name, { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  const stubResume = (body: unknown, ok = true) => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url) === "/api/members/u1/resume") return { ok, json: async () => body } as Response;
        return base(url, init);
      }),
    );
  };

  it("keeps typing as the default and puts attach a resume beside the text box", () => {
    mount("work");
    expect(textBox()).not.toBeNull();
    expect(buttons()).toContain("Attach a resume");
  });

  it("shows the file as a sent bubble, then lists the jobs and marks the ones already on the profile", async () => {
    stubResume({ jobs: [job("Google"), job("Etsy")] });
    mount("work", { ...ctx, jobs: [{ company: "Etsy", startMonth: "" }] });
    await attach();
    const text = container.textContent ?? "";
    expect(text).toContain("cv.pdf (");
    expect(text).toContain("reading it now");
    expect(text).toContain("Designer at Google");
    expect(text).toContain("Designer at Etsy, now (already on your profile)");
    expect(buttons()).toEqual(expect.arrayContaining(["add it", "none of them"]));
  });

  it("offers add all, only some of them and none of them when several jobs are new", async () => {
    stubResume({ jobs: [job("Google"), job("Etsy"), job("Spotify")] });
    mount("work");
    await attach();
    expect(buttons()).toEqual(expect.arrayContaining(["add all 3", "only some of them", "none of them"]));
  });

  it("adds every new job through import-jobs and moves on", async () => {
    reply = () => ({ ok: true, profile: profileAsking("funFact"), percent: 40, imported: 2 });
    stubResume({ jobs: [job("Google"), job("Etsy")] });
    const base = vi.mocked(fetch).getMockImplementation()!;
    mount("work");
    await attach();
    expect(base).toBeTruthy();
    await click("add both");
    const call = vi.mocked(fetch).mock.calls.find(([, init]) => String(init?.body).includes("import-jobs"))!;
    const body = JSON.parse(String(call[1]!.body));
    expect(body.intent).toBe("import-jobs");
    expect(body.jobs.map((j: { company: string }) => j.company)).toEqual(["Google", "Etsy"]);
    expect(body.jobs[0].startMonth).toBe("");
    expect(container.textContent).toContain("added 2 jobs to your profile");
  });

  it("lets some jobs be picked, shows existing ones as not selectable, then adds only the picked", async () => {
    reply = () => ({ ok: true, profile: profileAsking("funFact"), percent: 40, imported: 1 });
    stubResume({ jobs: [job("Google"), job("Etsy"), job("Spotify")] });
    mount("work", { ...ctx, jobs: [{ company: "Etsy", startMonth: "" }] });
    await attach();
    await click("only some of them");
    const rows = [...container.querySelectorAll("button[aria-pressed]")] as HTMLButtonElement[];
    expect(rows.find((r) => r.textContent?.includes("Etsy"))!.disabled).toBe(true);
    expect(button("add 2")).toBeTruthy();
    await click("Designer at Google, nowon");
    expect(button("add 1")).toBeTruthy();
    await click("add 1");
    const call = vi.mocked(fetch).mock.calls.find(([, init]) => String(init?.body).includes("import-jobs"))!;
    expect(JSON.parse(String(call[1]!.body)).jobs.map((j: { company: string }) => j.company)).toEqual(["Spotify"]);
  });

  it("returns to the typed question on none of them", async () => {
    stubResume({ jobs: [job("Google"), job("Etsy")] });
    mount("work");
    await attach();
    await click("none of them");
    expect(textBox()).not.toBeNull();
    expect(container.textContent).toContain("you can type it instead");
  });

  it.each([
    ["quota", "daily limit"],
    ["rate", "lot of resumes"],
    ["failed", "couldn't read any jobs"],
  ])("tells the %s error as a Tim message and keeps the typed question", async (extractError, copy) => {
    stubResume({ extractError });
    mount("work");
    await attach();
    expect(container.textContent).toContain(copy);
    expect(textBox()).not.toBeNull();
  });

  it("explains an upload refusal and keeps typing available", async () => {
    stubResume({ error: "Upload a PDF." }, false);
    mount("work");
    await attach();
    expect(container.textContent).toContain("Upload a PDF.");
    expect(textBox()).not.toBeNull();
  });
});

describe("Tim's wrap-up", () => {
  const items = [
    { tileId: "t8", title: "Opportunities", detail: "Jobs and internships", to: "/community/opportunities" },
    { tileId: "t14", title: "Alumni in Boston", detail: "3 nearby on Map", to: "/community" },
  ];
  const allAnswered = Object.fromEntries(ALUMNI.map((f) => [f.key, "x"])) as QuestProfile;
  const leaves: { to: string }[] = [];
  let closed = 0;

  function mountDone(exitTo?: string) {
    leaves.length = 0;
    closed = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(QuestPhone, {
          userId: "u1",
          profile: allAnswered,
          ctx,
          accepted: true,
          messages: [{ from: "tim", text: "the last answer" }],
          appendMessages: () => {},
          onAccepted: () => {},
          onProfileChange: () => {},
          onClose: () => void closed++,
          worthALook: items,
          exitTo,
          onLeave: (to: string) => void leaves.push({ to }),
        }),
      ),
    );
  }

  it("shows the Worth a look items as cards and drops View my profile", () => {
    mountDone();
    const cards = [...container.querySelectorAll("a.ag-msg-card")];
    expect(cards.map((c) => c.textContent)).toEqual(["OpportunitiesJobs and internships", "Alumni in Boston3 nearby on Map"]);
    expect(cards.map((c) => c.getAttribute("href"))).toEqual(["/community/opportunities", "/community"]);
    expect(container.textContent).not.toContain("View my profile");
    expect(container.textContent).not.toContain("pixel lab");
  });

  it("opens a card through the leave transition instead of a page load", async () => {
    mountDone();
    await act(async () => {
      (container.querySelectorAll("a.ag-msg-card")[1] as HTMLAnchorElement).click();
    });
    expect(leaves).toEqual([{ to: "/community" }]);
  });

  it("offers keep exploring the lab, which closes the phone, and go to DALI OS, which leaves to Home", async () => {
    mountDone();
    expect(buttons().filter((b) => b === "keep exploring the lab" || b === "go to DALI OS")).toEqual([
      "keep exploring the lab",
      "go to DALI OS",
    ]);
    await click("keep exploring the lab");
    expect(closed).toBe(1);
    expect(leaves).toEqual([]);
    await click("go to DALI OS");
    expect(leaves).toEqual([{ to: "/" }]);
  });

  it("goes back to the page the member came from when there is one", async () => {
    mountDone("/projects");
    await click("go to DALI OS");
    expect(leaves).toEqual([{ to: "/projects" }]);
  });

  it("ends the last answer with Tim's thank-you and the Worth a look lead-in", async () => {
    const seen: string[] = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    reply = () => ({ ok: true, profile: allAnswered, percent: 100, say: null });
    act(() =>
      root.render(
        createElement(QuestPhone, {
          userId: "u1",
          profile: profileAsking("funFact"),
          ctx,
          accepted: true,
          messages: [{ from: "tim", text: "hi" }],
          appendMessages: (ms: ChatMessage[]) => seen.push(...ms.map((m) => m.text)),
          onAccepted: () => {},
          onProfileChange: () => {},
          onClose: () => {},
        }),
      ),
    );
    await type(textBox() as HTMLInputElement, "I juggle");
    await click("Send");
    expect(seen.at(-1)).toBe(
      "thanks for catching up! it was really good to hear what you're up to. here are a few things worth a look, based on your answers:",
    );
  });
});
