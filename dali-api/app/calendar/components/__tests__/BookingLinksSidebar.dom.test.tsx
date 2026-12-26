// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { CalendarSidebar, BookingLinksSection } from "~/calendar/components/CalendarSidebar";
import { DEFAULT_LAYER_VISIBILITY } from "~/calendar/lib/layers";
import type { LoaderData } from "~/calendar/lib/types";
import { bodyText, mockClipboard, mountPage } from "~/booking/components/__tests__/harness";

vi.mock("~/components/activities/HuntSpot", () => ({
  HuntSpot: ({ spot }: { spot: string }) => <span data-spot={spot} />,
}));

const links: NonNullable<LoaderData["bookingLinks"]> = [
  { id: "l1", title: "General meeting", artSalt: null, paused: false, url: "https://os.example.edu/book/ada/chat" },
  { id: "l2", title: "Design office hours", artSalt: null, paused: false, url: "https://os.example.edu/book/ada/oh" },
  { id: "l3", title: "Partner intro", artSalt: null, paused: true, url: "https://os.example.edu/book/ada/partner" },
];

const mountSection = (value: LoaderData["bookingLinks"]) => mountPage(<BookingLinksSection links={value} />);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("BookingLinksSection", () => {
  it("lists each link with a copy button and a Manage link", async () => {
    await mountSection(links);
    expect(document.body.querySelector("h2")?.textContent).toBe("Booking links");
    expect(document.body.querySelector("a[href='/calendar/booking-links']")?.textContent).toBe("Manage");
    expect(bodyText()).toContain("General meeting");
    expect(bodyText()).toContain("Design office hours");
    expect(document.body.querySelectorAll("button[aria-label^='Copy link for']")).toHaveLength(2);
    expect(document.body.querySelectorAll("[data-link-art]")).toHaveLength(3);
  });

  it("shows paused links muted, marked Paused, with no copy button", async () => {
    await mountSection(links);
    expect(bodyText()).toContain("Paused");
    expect(document.body.querySelector("button[aria-label='Copy link for Partner intro']")).toBeNull();
  });

  it("copies the link's address and flips to Copied for about two seconds", async () => {
    const clip = mockClipboard();
    await mountSection(links);
    vi.useFakeTimers();
    const copy = document.body.querySelector<HTMLElement>("button[aria-label='Copy link for Design office hours']")!;
    await act(async () => {
      copy.click();
    });
    expect(clip).toHaveBeenCalledWith("https://os.example.edu/book/ada/oh");
    expect(bodyText()).toContain("Copied");
    expect(document.body.querySelector("button[aria-label='Copy link for Design office hours']")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(bodyText()).not.toContain("Copied");
    expect(document.body.querySelector("button[aria-label='Copy link for Design office hours']")).not.toBeNull();
  });

  it("says so when there are no links yet", async () => {
    await mountSection([]);
    expect(bodyText()).toContain("No booking links yet.");
    expect(document.body.querySelector("a[href='/calendar/booking-links']")).not.toBeNull();
  });

  it("renders nothing when the loader sent no links", async () => {
    await mountSection(undefined);
    expect(bodyText()).not.toContain("Booking links");
  });
});

describe("CalendarSidebar", () => {
  const data = {
    timezone: "America/New_York",
    calendarLinks: [],
    generalCalendar: "ok",
    hasDirectory: true,
    bookingLinks: links,
  } as unknown as LoaderData;

  const sidebar = (
    logged: boolean,
    myRoles: ComponentProps<typeof CalendarSidebar>["myRoles"] = [],
    over: Partial<ComponentProps<typeof CalendarSidebar>> = {},
  ) => (
    <CalendarSidebar
      data={data}
      focusDate={new Date("2026-12-01T12:00:00Z")}
      onPickDate={() => {}}
      hiddenCals={new Set()}
      toggleHiddenCal={() => {}}
      layers={{ ...DEFAULT_LAYER_VISIBILITY, logged }}
      view="week"
      onChangeView={() => {}}
      drawerOpen={false}
      onCloseDrawer={() => {}}
      myRoles={myRoles}
      roleColors={{}}
      roleHours={{}}
      hoursScope="week"
      onChangeHoursScope={() => {}}
      hoursRangeLabel=""
      setRoleColor={() => {}}
      onHoverRole={() => {}}
      users={[]}
      groups={[]}
      onMeetWith={() => {}}
      onMeetWithGroup={() => {}}
      {...over}
    />
  );

  it("shows the section under Meet with in calendar mode", async () => {
    await mountPage(sidebar(false));
    const headings = [...document.body.querySelectorAll("aside h2")].map((h) => h.textContent);
    expect(headings).toEqual(["Meet with", "Booking links", "My calendars"]);
  });

  it("puts the timesheet hunt codes in timesheet mode only", async () => {
    await mountPage(sidebar(false));
    expect(document.body.querySelector("[data-spot]")).toBeNull();
    await mountPage(sidebar(true));
    const spots = [...document.body.querySelectorAll("aside [data-spot]")].map((s) => s.getAttribute("data-spot"));
    expect(spots).toEqual(["timesheet-entry", "jobx-extension"]);
  });

  it("hides it in timesheet mode, like Meet with", async () => {
    await mountPage(sidebar(true));
    expect(bodyText()).not.toContain("Booking links");
    expect(bodyText()).not.toContain("Meet with");
  });

  it.each([
    ["week", false],
    ["day", false],
    ["month", true],
    ["agenda", true],
  ] as const)("says the time zone beside the %s view only when its grid has no corner for it: %s", async (view, said) => {
    await mountPage(sidebar(false, [], { view }));
    expect(bodyText().includes("Times are in Eastern time")).toBe(said);
  });

  it("switches the view from the rail", async () => {
    const onChangeView = vi.fn();
    await mountPage(sidebar(false, [], { onChangeView }));
    const month = [...document.body.querySelectorAll<HTMLElement>("aside [role='radio']")].find((r) => r.textContent === "Month")!;
    await act(async () => month.click());
    expect(onChangeView).toHaveBeenCalledWith("month");
  });

  it("shows the calendars in a drawer on a phone, and closes it on Escape", async () => {
    const onCloseDrawer = vi.fn();
    await mountPage(sidebar(false, [], { drawerOpen: true, onCloseDrawer }));
    const dialog = document.body.querySelector("[role='dialog']");
    expect(dialog?.textContent).toContain("Calendars");
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onCloseDrawer).toHaveBeenCalled();
  });

  it("opens a role's colors on a raised surface over the rows below", async () => {
    await mountPage(sidebar(true, [{ assignmentType: "Custom", roleRefId: "r1", label: "Barista" }] as never));
    await act(async () => {
      document.body.querySelector<HTMLElement>("button[aria-label='Change color for Barista']")!.click();
    });
    expect(document.body.querySelector("button[aria-label='Color 1']")!.parentElement!.classList).toContain("os-surface");
  });
});

describe("removing a role from Hours by role", () => {
  it("works from the keyboard", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (calls.push(String(url)), new Response("{}", { status: 200 }))));
    await mountPage(
      <CalendarSidebar
        {...({
          data: { timezone: "America/New_York", calendarLinks: [], generalCalendar: "ok", hasDirectory: true } as unknown as LoaderData,
          focusDate: new Date("2026-12-01T12:00:00Z"),
          onPickDate: () => {},
          hiddenCals: new Set(),
          toggleHiddenCal: () => {},
          layers: { ...DEFAULT_LAYER_VISIBILITY, logged: true },
          view: "week",
          onChangeView: () => {},
          drawerOpen: false,
          onCloseDrawer: () => {},
          myRoles: [{ assignmentType: "Custom", roleRefId: "h1", label: "Library desk", title: "Library desk", hourly: 0 }],
          roleColors: {},
          roleHours: {},
          hoursScope: "week",
          onChangeHoursScope: () => {},
          hoursRangeLabel: "",
          setRoleColor: () => {},
          onHoverRole: () => {},
          users: [],
          groups: [],
          onMeetWith: () => {},
          onMeetWithGroup: () => {},
        } as unknown as ComponentProps<typeof CalendarSidebar>)}
      />,
    );
    const remove = document.body.querySelector<HTMLButtonElement>("button[aria-label='Remove Library desk']")!;
    await act(async () => remove.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    expect(document.body.querySelector("[role=dialog]")?.textContent).toContain("Library desk");
  });
});
