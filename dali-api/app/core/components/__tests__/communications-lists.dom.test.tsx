// @vitest-environment jsdom
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appliedFilters, pickFilter } from "~/components/__tests__/filter-bar-helpers";
import { DialogProvider } from "~/components/ui/dialog";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { ToastProvider } from "~/components/ui/toast";

vi.mock("~/lib/db.server");
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
const zone = vi.hoisted(() => ({ current: "America/New_York" }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => zone.current }));
vi.mock("../listserv/parts", async (original) => ({
  ...(await original<typeof import("../listserv/parts")>()),
  EmailBodyEditor: ({ onChange }: { onChange: (blocks: unknown[]) => void }) => (
    <button type="button" onClick={() => onChange([{ type: "text", id: "b1", text: "Hi" }])}>
      Write body
    </button>
  ),
}));

import { AnnouncementsPage, type AnnouncementItem, type AnnouncementsData } from "../AnnouncementsPage";
import { BannersList, sortBanners } from "../banners/BannersList";
import { groupSubmissions, ListservPage } from "../listserv/ListservPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function mount(Page: ComponentType, url = "/") {
  router = createMemoryRouter(
    [
      {
        path: "*",
        action: async () => ({ ok: true }),
        element: (
          <ToastProvider>
            <DialogProvider>
              <PageRowControlsScope>
                <PageTabRow label="Views" tabs={[]} />
                <Page />
              </PageRowControlsScope>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  await act(async () => root.render(<RouterProvider router={router} />));
}
const text = () => host.textContent ?? "";
const button = (label: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === label).pop()!;
const press = (label: string) => act(async () => button(label).click());
const fill = (placeholder: string, value: string) =>
  act(async () => {
    const field = document.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const rows = () => [...host.querySelectorAll("ul > li")].map((r) => r.textContent ?? "");
const search = () => router.state.location.search;

const item = (id: string, over: Partial<AnnouncementItem> = {}): AnnouncementItem => ({
  id,
  title: `Title ${id}`,
  body: null,
  status: "sent",
  lastError: null,
  author: "Ada",
  audience: "Whole lab",
  sendAt: "2026-03-01T12:00:00Z",
  dueAt: null,
  ccDartmouth: false,
  recipients: 10,
  completed: 4,
  ...over,
});
const announcements = (over: Partial<AnnouncementsData> = {}): AnnouncementsData => ({
  members: [],
  groups: [],
  publishedForms: [],
  pending: [item("p", { status: "scheduled" })],
  sent: [item("s"), item("f", { status: "failed", lastError: "The form was unpublished." })],
  sentNextCursor: null,
  matching: 3,
  total: 3,
  ...over,
});

describe("Announcements", () => {
  it("is one list, unsent first, with a status on every row", async () => {
    const data = announcements();
    await mount(() => <AnnouncementsPage data={data} />);
    expect(rows().map((r) => r.match(/Scheduled|Failed|Sent/)?.[0])).toEqual(["Scheduled", "Sent", "Failed"]);
    expect(text()).toContain("The form was unpublished.");
    expect(text()).toContain("3 announcements");
  });

  it("gives a send time in the reader's own zone, and names the zone", async () => {
    zone.current = "America/Chicago";
    const data = announcements({ pending: [item("p", { status: "scheduled", sendAt: "2027-01-03T03:30:00Z" })] });
    await mount(() => <AnnouncementsPage data={data} />);
    expect(rows()[0]).toContain("9:30 PM CT");
    zone.current = "America/New_York";
  });

  it("says which zone the send time is typed in", async () => {
    vi.stubEnv("TZ", "America/Denver");
    const data = announcements();
    await mount(() => <AnnouncementsPage data={data} />);
    await press("New announcement");
    await act(async () => document.querySelector<HTMLElement>("[aria-label='Schedule for later']")!.click());
    expect(document.body.textContent).toContain("In your time zone, MT");
    vi.unstubAllEnvs();
  });

  it("puts the status beside the subject, before who sent it", async () => {
    await mount(Listserv);
    expect(rows()[1]).toMatch(/Subject ready\s*Ready to send.*Grace/);
  });

  it("opens an old ?view=sent link on that filter", async () => {
    const data = announcements({ pending: [], matching: 1 });
    await mount(() => <AnnouncementsPage data={data} />, "/?view=sent");
    expect(appliedFilters()).toEqual({ Status: "Sent" });
    expect(text()).toContain("1 of 3 announcements");
  });

  it("loads more with the search and status that are on", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ items: [item("older")], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const data = announcements({ pending: [], sentNextCursor: "2026|x", matching: 40 });
    await mount(() => <AnnouncementsPage data={data} />, "/?view=sent&q=demo");
    const more = [...host.querySelectorAll("button")].find((b) => /more/i.test(b.textContent ?? ""))!;
    await act(async () => more.click());
    const url = new URL(fetchMock.mock.calls[0][0], "http://x");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "demo", view: "sent", cursor: "2026|x" });
    expect(text()).toContain("Title older");
  });

  it("tells an empty list from a filter with no matches", async () => {
    const none = announcements({ pending: [], sent: [], matching: 0, total: 0 });
    await mount(() => <AnnouncementsPage data={none} />);
    expect(text()).toContain("No announcements yet");
    act(() => root.unmount());
    root = createRoot(host);
    const filtered = announcements({ pending: [], sent: [], matching: 0 });
    await mount(() => <AnnouncementsPage data={filtered} />, "/?q=zzz");
    expect(text()).toContain("No announcements match");
  });
});

it("shows a new announcement by clearing the filter and search it would be hidden behind", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ count: 1 })));
  const data = announcements();
  await mount(() => <AnnouncementsPage data={data} />, "/?view=failed&q=demo&audience=all");
  await press("New announcement");
  await fill("What do people need to do?", "Fill in the form");
  const wholeLab = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Whole lab"))!;
  if (wholeLab.getAttribute("aria-pressed") !== "true") await act(async () => wholeLab.click());
  await press("Send now");
  await press("Send");
  await vi.waitFor(() => expect(search()).toBe("?audience=all"));
});

const submission = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  status,
  subject: `Subject ${id}`,
  content: [],
  attachments: [],
  sendBy: null,
  sentOn: null,
  note: null,
  feedback: null,
  submittedAt: "2026-03-01T12:00:00Z",
  submitter: { id: "u1", name: "Grace Hopper" },
  ...over,
});
const listserv = {
  viewerId: "me",
  isAdmin: false,
  isLead: true,
  lead: { id: "me", name: "Me" },
  fromAddress: "dali@dartmouth.edu",
  candidates: [],
  today: "2026-03-10",
  submissions: [
    submission("old", "Submitted"),
    submission("sent", "Sent", { sentOn: "2026-03-09" }),
    submission("ready", "Approved", { submittedAt: "2026-03-05T12:00:00Z" }),
  ],
};
const Listserv = () => (
  <SidePanelSlotProvider>
    <ListservPage data={listserv as never} />
  </SidePanelSlotProvider>
);

describe("Listserv", () => {
  it("groups the emails by what a lead does next, and keeps the ready to send summary", async () => {
    await mount(Listserv);
    expect(text()).toContain("1 email ready to send");
    expect(rows().map((r) => r.match(/Subject (ready|old|sent)/)?.[1])).toEqual(["old", "ready", "sent"]);
    expect([...host.querySelectorAll("section h2")].map((h) => h.textContent)).toEqual(["Needs review", "Ready to send", "Sent"]);
    expect(rows().map((r) => r.match(/Ready to send|In review|Sent/)?.[0])).toEqual(["In review", "Ready to send", "Sent"]);
  });

  it("opens an old ?view=sent link on that filter, and ?view=queue on everything", async () => {
    await mount(Listserv, "/?view=sent");
    expect(rows()).toHaveLength(1);
    act(() => root.unmount());
    root = createRoot(host);
    await mount(Listserv, "/?view=queue");
    expect(rows()).toHaveLength(3);
  });

  it("opens an email in the side panel, named in the URL", async () => {
    await mount(Listserv);
    await act(async () => [...host.querySelectorAll("li button")].find((b) => b.textContent?.includes("Subject old"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(search()).toBe("?side=submission%3Aold");
    const panel = host.querySelector('[data-side-panel="submission"]');
    expect(panel?.textContent).toContain("1 of 3");
    expect(panel?.textContent).toContain("Approve");
  });

  it("filters by status into the URL", async () => {
    await mount(Listserv);
    await pickFilter("Status", "In review");
    expect(search()).toBe("?view=submitted");
    expect(rows()).toHaveLength(1);
    expect(text()).toContain("1 of 3 emails");
  });

  it("shows a new submission by clearing the filter and search it would be hidden behind", async () => {
    await mount(Listserv, "/?view=sent&q=Grace");
    expect(rows()).toHaveLength(1);
    await press("Submit an email");
    await fill("Include the what, when and where", "Demo day");
    await press("Write body");
    await press("Submit for review");
    await vi.waitFor(() => expect(search()).toBe(""));
    expect(rows()).toHaveLength(3);
  });

  const ListservAsAdmin = () => <ListservPage data={{ ...listserv, isAdmin: true, candidates: [] } as never} />;
  const settings = () => host.querySelector("section[aria-label='Listserv settings']");

  it("shows an admin the settings in place of the list, and nothing to save until something changes", async () => {
    await mount(ListservAsAdmin, "/?tab=settings");
    expect(settings()).not.toBeNull();
    expect(rows()).toHaveLength(0);
    expect(host.querySelector("[data-save-bar]")).toBeNull();
    const from = host.querySelector<HTMLInputElement>("input[type=email]")!;
    const saved = from.value;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(from, "new@example.edu");
      from.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("[data-save-bar]")).not.toBeNull();
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Discard")!.click());
    expect(from.value).toBe(saved);
    expect(host.querySelector("[data-save-bar]")).toBeNull();
  });

  it("ignores a settings link for anyone else", async () => {
    await mount(Listserv, "/?tab=settings");
    expect(settings()).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  const markSent = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Mark as sent")!;
  it("only makes Mark as sent the main button when something is ready", async () => {
    await mount(Listserv);
    expect(markSent().className).toContain("dali-btn--primary");
    act(() => root.unmount());
    root = createRoot(host);
    await mount(() => <ListservPage data={{ ...listserv, submissions: [submission("old", "Submitted")] } as never} />);
    expect(markSent().className).not.toContain("dali-btn--primary");
  });

  it("orders each group by send-by date, and sent emails by the day they went out", () => {
    const row = (id: number, status: "Submitted" | "Sent" | "ChangesRequested", sendBy: string | null, sentOn: string | null = null, by = "u1") => ({
      id, status, sendBy, sentOn, submitter: { id: by },
    });
    const rows = [
      row(1, "Sent", null, "2026-05-02"),
      row(2, "Sent", null, "2026-05-09"),
      row(3, "Submitted", null),
      row(4, "Submitted", "2026-05-20", null, "me"),
      row(5, "Submitted", "2026-05-12"),
      row(6, "ChangesRequested", "2026-05-01"),
    ];
    const ids = (isLead: boolean) => groupSubmissions(rows, { isLead, viewerId: "me" }).map((g) => [g.title, g.items.map((s) => s.id)]);
    expect(ids(true)).toEqual([["Needs review", [5, 4, 3]], ["Waiting on the submitter", [6]], ["Sent", [2, 1]]]);
    expect(ids(false)).toEqual([["Changes requested", [6]], ["In review", [4, 5, 3]], ["Sent", [2, 1]]]);
  });
});

describe("Banners", () => {
  it("sorts live first, then scheduled, drafts and ended, newest first in each", () => {
    const sorted = sortBanners([
      { id: "ended", status: "ended" as const, startsAt: "2026-05-09" },
      { id: "live-old", status: "live" as const, startsAt: "2026-05-01" },
      { id: "draft", status: "draft" as const, startsAt: "2026-06-01" },
      { id: "live-new", status: "live" as const, startsAt: "2026-05-05" },
      { id: "scheduled", status: "scheduled" as const, startsAt: "2026-07-01" },
    ]);
    expect(sorted.map((b) => b.id)).toEqual(["live-new", "live-old", "scheduled", "draft", "ended"]);
  });

  it("shows an empty state of its own", async () => {
    await mount(() => <BannersList data={{ banners: [], groups: [], now: "2026-05-05T00:00:00Z" }} />);
    expect(text()).toContain("No banners yet");
  });
});
