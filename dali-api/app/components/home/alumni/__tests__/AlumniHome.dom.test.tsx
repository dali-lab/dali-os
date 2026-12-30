// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import type { TimelineEvent } from "~/components/home/timeline/term-timeline";
import AlumniHome, { type AlumniHomeData } from "../AlumniHome";
import type { HomePhoto } from "../LabPhotos";

vi.mock("~/community/components/GalleryMasonry", () => ({ galleryPostHref: (id: string) => `/community/gallery/${id}` }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const event: TimelineEvent = {
  id: "e1",
  source: "alumni",
  title: "Boston alumni drinks",
  startsAt: "2027-01-14T23:30:00Z",
  hostName: "Ada Lovelace",
  location: "Aeronaut Brewing",
  goingCount: 14,
  classmates: 0,
  viewerGoing: false,
  attendees: [{ id: "u2", name: "Grace Hopper", photoUrl: null }],
  href: null,
};
const photo = (n: number, caption: string | null = `Photo ${n}`): HomePhoto => ({
  id: `g${n}`,
  imageUrl: `thumb${n}.jpg`,
  displayUrl: `display${n}.jpg`,
  color: null,
  caption,
  author: { name: "Ada Lovelace" },
});
const update = {
  id: "story:s1",
  kind: "story" as const,
  at: "2026-12-23T15:00:00Z",
  title: "Notes from crit night",
  source: "Story by Ada Lovelace",
  href: "/stories/s1",
  imageUrl: null,
};

async function mount(data: Partial<AlumniHomeData> = {}, onboarding = false, action = vi.fn(async () => ({ ok: true }))) {
  const Page = () =>
    createElement(
      ToastProvider,
      null,
      createElement(AlumniHome, {
        now: Date.parse("2026-12-29T15:00:00Z"),
        tz: "America/New_York",
        greeting: "Good morning, Priya",
        detail: "Week 4 of 26S",
        action: null,
        profile: onboarding ? { step: null } : null,
        data: { events: [], updates: [], photos: [], ...data },
      }),
    );
  const Stub = createRoutesStub([
    { path: "/", Component: Page },
    { path: "/community", action, Component: () => null },
  ]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(Stub, { initialEntries: ["/"] })));
  return host;
}
const section = (el: HTMLElement, name: string) => el.querySelector<HTMLElement>(`section[aria-label="${name}"]`);

describe("AlumniHome", () => {
  it("greets over the Baker art and puts coming up before the updates", async () => {
    const el = await mount({ events: [event], updates: [update], photos: [photo(1)] });
    expect(el.querySelector("h1")!.textContent).toBe("Good morning, Priya");
    expect([...el.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Coming up", "Latest updates", "Around the lab"]);
  });

  it("shows when, where, who and how many, in the viewer's zone", async () => {
    const row = section(await mount({ events: [event] }), "Coming up")!.querySelector("li")!;
    expect(row.querySelector("time")!.textContent).toBe("Jan14");
    expect(row.textContent).toContain("Thu 6:30 PM, Aeronaut Brewing");
    expect(row.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("14 going");
  });

  it("RSVPs through Community and says Going", async () => {
    let body: FormData | null = null;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const action = vi.fn(async ({ request }: { request: Request }) => {
      body = await request.formData();
      await gate;
      return { ok: true };
    });
    const el = await mount({ events: [event] }, false, action as never);
    await act(async () => el.querySelector<HTMLButtonElement>('button[aria-label="RSVP to Boston alumni drinks"]')!.click());
    expect(section(el, "Coming up")!.textContent).toContain("Going");
    await vi.waitFor(() => expect(Object.fromEntries(body!)).toEqual({ intent: "rsvp", eventId: "e1", going: "true" }));
    await act(async () => release());
  });

  it("links a DALI meeting to its page instead of offering an RSVP", async () => {
    const el = await mount({ events: [{ ...event, source: "dali", href: "/calendar/meeting/m1", attendees: [] }] });
    expect(section(el, "Coming up")!.querySelector('a[href="/calendar/meeting/m1"]')!.textContent).toBe("View");
    expect(el.textContent).not.toContain("RSVP");
  });

  it("leaves Latest updates out when nothing has been published", async () => {
    const el = await mount();
    expect(section(el, "Latest updates")).toBeNull();
    expect(section(el, "Coming up")!.textContent).toContain("Host an event");
    expect(section(el, "Around the lab")!.textContent).toContain("No photos in the gallery yet.");
  });

  it.each([1, 2, 3, 4, 5, 6])("lays out %i photos without dropping one of the first five", async (n) => {
    const el = await mount({ photos: Array.from({ length: n }, (_, i) => photo(i)) });
    expect(section(el, "Around the lab")!.querySelectorAll("img")).toHaveLength(Math.min(n, 5));
  });

  it("names an uncaptioned photo by who took it", async () => {
    const el = await mount({ photos: [photo(1, null)] });
    expect(el.querySelector("img")!.getAttribute("alt")).toBe("Photo by Ada Lovelace");
  });

  it("keeps the unfinished profile prompt until it is done", async () => {
    expect(section(await mount({}, true), "Alumni profile")).not.toBeNull();
    act(() => root?.unmount());
    expect(section(await mount(), "Alumni profile")).toBeNull();
  });
});
