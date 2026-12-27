// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom, typeInto } from "~/test-utils/render";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/email/components/MailBody", () => ({ MailBody: () => null }));
vi.mock("~/email/components/ApplicantLinkSection", () => ({ ApplicantLinkSection: () => null }));
vi.mock("~/components/activities/HuntSpot", () => ({ HuntSpot: () => null }));
vi.mock("~/email/lib/email.server", () => ({ loadEmailPage: vi.fn(), submitEmailAction: vi.fn() }));
vi.mock("~/email/components/AccountsModal", () => ({ AccountsModal: () => null, connectHref: () => "" }));
vi.mock("~/email/components/PersonalInboxConsent", () => ({ PersonalInboxConsent: () => null }));
vi.mock("~/lib/upload-client", async (load) => ({
  ...(await load<object>()),
  uploadFileToS3: async (f: File) => ({ s3Key: `email-attachments/${f.name}`, fileName: f.name, contentType: "application/pdf", sizeBytes: 10 }),
}));

import EmailPage, { shouldRevalidate } from "~/email/routes/email";
import { LeaveGuard } from "~/components/leave-guard";
import { DialogProvider } from "~/components/ui/dialog";

type Fields = Record<string, string>;
type Draft = { id: string; threadId: string | null; to: string; body: string };

const tick = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const thread = (id: string, subject: string, unread = false) => ({
  id, accountId: "a1", threadId: id, from: "Grace <grace@x.edu>", to: "lab@x.edu", subject, snippet: "", date: "2026-12-26T01:30:00.000Z", unread, messageCount: 1,
});

let drafts: Draft[];
let posts: Fields[];
let loads: string[];
let answer: (fields: Fields) => unknown;
let router: ReturnType<typeof createMemoryRouter>;

function load({ request }: { request: Request }) {
  const params = new URL(request.url).searchParams;
  loads.push(params.toString());
  const threads = [thread("t1", "First thread"), thread("t2", "Second thread")];
  const open = [...threads, thread("t3", "Older thread")].find((t) => `a1~${t.threadId}` === params.get("t"));
  return {
    accounts: [{ id: "a1", address: "lab@x.edu", label: "Lab", connected: true, kind: "Shared", archived: false }],
    view: "inbox", inbox: null, folder: "inbox", query: "", ask: "", aiEnabled: false, mailHidden: false, unread: {},
    drafts: drafts.map((d) => ({ ...d, accountId: "a1", cc: "", bcc: "", subject: "", shared: false, mine: true, author: "Me", attachments: [], updatedAt: "2026-12-26T01:30:00.000Z" })),
    feed: { threads, next: { a1: "p2" }, errors: [] },
    selected: open
      ? {
          error: false, accountId: "a1", threadId: open.threadId, comments: [], applicantLinksEnabled: false, applicantLink: null,
          messages: [{ id: "m1", from: open.from, to: open.to, cc: "", subject: open.subject, date: open.date, html: null, text: "Hi", attachments: [] }],
        }
      : null,
  };
}

async function open(url: string) {
  router = createMemoryRouter(
    [
      {
        path: "/email",
        element: (
          <DialogProvider>
            <EmailPage />
            <LeaveGuard />
          </DialogProvider>
        ),
        loader: load,
        shouldRevalidate,
        action: async ({ request }) => {
          const fields = Object.fromEntries(await request.formData()) as Fields;
          posts.push(fields);
          return answer(fields);
        },
      },
    ],
    { initialEntries: [url] },
  );
  renderDom(<RouterProvider router={router} />);
  await tick();
}

const find = (name: string, sel = "a, button") =>
  [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === name || e.getAttribute("aria-label") === name);
const press = async (name: string) => {
  const el = find(name);
  if (!el) throw new Error(`no "${name}"`);
  click(el);
  await tick();
};
const row = (subject: string) => [...document.querySelectorAll<HTMLElement>("section[aria-label='Messages'] a")].find((a) => a.textContent?.includes(subject));
const openRow = async (subject: string) => {
  click(row(subject)!);
  await tick();
};
const message = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Message']");
const heading = () => document.querySelector("section[aria-label='Reader'] h2")?.textContent;
const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]')?.textContent ?? null;

beforeEach(() => {
  drafts = [];
  posts = [];
  loads = [];
  answer = (f) => (f.intent === "send" ? { ok: true, sent: true } : { ok: true, draftId: "d1" });
  toast.error.mockReset();
  toast.success.mockReset();
  vi.unstubAllGlobals();
});

describe("text typed into an email", () => {
  it("asks before another thread drops a reply, and keeps it when you stay", async () => {
    await open("/email?t=a1~t1");
    await press("Reply");
    typeInto(message()!, "Dear Grace");
    await openRow("Second thread");
    expect(dialog()).toContain("Discard changes?");
    await press("Keep editing");
    expect(message()!.value).toBe("Dear Grace");
    expect(router.state.location.search).toBe("?t=a1~t1");
    await openRow("Second thread");
    await press("Discard");
    expect(dialog()).toBeNull();
    expect(heading()).toBe("Second thread");
    expect(message()).toBeNull();
  });

  it("doesn't ask when nothing was typed or it is all saved", async () => {
    await open("/email?t=a1~t1");
    await press("Reply");
    await openRow("Second thread");
    expect(dialog()).toBeNull();
    expect(heading()).toBe("Second thread");
    await press("Reply");
    typeInto(message()!, "Saved text");
    await press("Save draft");
    await openRow("First thread");
    expect(dialog()).toBeNull();
    expect(heading()).toBe("First thread");
  });

  it("asks before Discard drops unsaved text, and closes a clean message at once", async () => {
    await open("/email");
    await press("Compose");
    typeInto(message()!, "Hello");
    await press("Discard draft");
    expect(dialog()).toContain("Discard changes?");
    await press("Keep editing");
    expect(message()!.value).toBe("Hello");
    typeInto(message()!, "");
    await press("Discard draft");
    expect(dialog()).toBeNull();
    expect(message()).toBeNull();
  });

  it("asks before Back on a phone and before Compose drops it", async () => {
    await open("/email");
    await press("Compose");
    typeInto(message()!, "Hello");
    await press("Back");
    expect(dialog()).toContain("Discard changes?");
    await press("Discard");
    expect(message()).toBeNull();

    await openRow("First thread");
    await press("Reply");
    typeInto(message()!, "A reply");
    await press("Compose");
    expect(dialog()).toContain("Discard changes?");
    await press("Keep editing");
    expect(message()!.value).toBe("A reply");
  });

  it("opens the clicked thread instead of leaving a new message over it", async () => {
    await open("/email");
    await press("Compose");
    await openRow("Second thread");
    expect(heading()).toBe("Second thread");
  });

  it("asks the browser before the tab closes", async () => {
    await open("/email");
    await press("Compose");
    typeInto(message()!, "Hello");
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});

describe("attaching a file", () => {
  const attach = async (name: string) => {
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], name, { type: "application/pdf" })] });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await tick();
  };

  it("adds it to the draft that Send sends", async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ ok: true, draftId: "d7", attachments: [{ id: "f1", filename: "plan.pdf", contentType: "application/pdf", sizeBytes: 10 }] }),
    );
    vi.stubGlobal("fetch", fetched);
    await open("/email?t=a1~t1");
    await press("Reply");
    typeInto(message()!, "See attached");
    await attach("plan.pdf");
    expect(fetched.mock.calls[0]![0]).toBe("/api/email/draft");
    expect(Object.fromEntries(fetched.mock.calls[0]![1].body as FormData)).toMatchObject({ intent: "attach", body: "See attached", filename: "plan.pdf" });
    expect(find("Remove plan.pdf")).toBeTruthy();
    await press("Send");
    expect(posts).toMatchObject([{ intent: "send", draftId: "d7", body: "See attached" }]);
  });

  it("says so in plain words when the answer isn't JSON, and puts back a file it couldn't remove", async () => {
    let next: () => Promise<Response> = async () => new Response("<!DOCTYPE html>", { headers: { "content-type": "text/html" } });
    vi.stubGlobal("fetch", vi.fn(() => next()));
    await open("/email?t=a1~t1");
    await press("Reply");
    await attach("plan.pdf");
    expect(toast.error).toHaveBeenLastCalledWith("Couldn't attach that file.");
    next = async () => Response.json({ ok: true, draftId: "d7", attachments: [{ id: "f1", filename: "plan.pdf", contentType: "application/pdf", sizeBytes: 10 }] });
    await attach("plan.pdf");
    next = async () => Promise.reject(new TypeError("Failed to fetch"));
    await press("Remove plan.pdf");
    expect(toast.error).toHaveBeenLastCalledWith("Couldn't remove that file.");
    expect(find("Remove plan.pdf")).toBeTruthy();
  });
});

describe("archive and mark unread", () => {
  const olderPage = () =>
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ threads: [thread("t3", "Older thread")], next: {}, errors: [] })));
  const unreadDot = () => row("Older thread")!.querySelector("span.truncate")!.className.includes("font-semibold");

  it.each(["Archive", "Mark unread"])("keeps the thread open and the list as it was when %s is refused", async (name) => {
    olderPage();
    answer = () => Response.json({ error: "Gmail didn't respond. Try again." }, { status: 502 });
    await open("/email");
    await press("Load more");
    await openRow("Older thread");
    await press(name);
    expect(toast.error).toHaveBeenCalledWith("Gmail didn't respond. Try again.");
    expect(heading()).toBe("Older thread");
    expect(unreadDot()).toBe(false);
  });

  it("closes the thread and takes the row out once it is archived", async () => {
    olderPage();
    await open("/email");
    await press("Load more");
    await openRow("Older thread");
    await press("Archive");
    expect(posts).toEqual([{ intent: "archive", accountId: "a1", threadId: "t3" }]);
    expect(router.state.location.search).toBe("");
    expect(row("Older thread")).toBeUndefined();
  });

  it("doesn't reload the open thread after Mark unread, which would mark it read again", async () => {
    olderPage();
    await open("/email");
    await press("Load more");
    await openRow("Older thread");
    loads.length = 0;
    await press("Mark unread");
    expect(loads).toEqual([""]);
    expect(unreadDot()).toBe(true);
  });
});
