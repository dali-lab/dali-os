// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { click, renderDom } from "~/test-utils/render";
import { ReplaceCoInterviewer } from "../ReplaceCoInterviewer";

const row = (id: string, firstName: string, photoUrl: string | null, domainId = "d") => ({
  id, userId: `user-${id}`, domainId, user: { firstName, lastName: "Lee", photoUrl }, domain: { name: "Design" },
});
const seat = (id: string, interviewerName: string) => ({
  assignmentId: `seat-${id}`, role: "InDomain" as const, interviewerName, interviewerUserId: `user-${id}`,
});

afterEach(() => vi.unstubAllGlobals());

const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const trigger = (label: string) => document.querySelector(`button[aria-label="${label}"]`)!;

describe("ReplaceCoInterviewer", () => {
  it("shows photos for the people on the interview and the people who can step in", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const rows = [row("a", "Ada", "https://img.test/a.png"), row("b", "Bo", null), row("c", "Cy", "https://img.test/c.png")];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(rows)));
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <ReplaceCoInterviewer
            interviewId="i" cycleId="c" interviewRoundId="r" applicantDomainId="d"
            seats={[seat("a", "Ada Lee"), seat("b", "Bo Lee")]} seatedUserIds={["user-a", "user-b"]}
          />
        ),
      },
    ]);
    renderDom(<ToastProvider><Stub /></ToastProvider>);
    await act(async () => (trigger("Replace co-interviewer") as HTMLElement).click());

    click(trigger("Interviewer to replace"));
    expect(options().map((o) => o.querySelector("img")?.getAttribute("src") ?? null)).toEqual([expect.stringContaining("a.png"), null]);
    click(options()[0]);

    click(trigger("Replacement interviewer"));
    expect(options()).toHaveLength(1);
    expect(options()[0].textContent).toContain("Cy Lee");
    expect(options()[0].querySelector("img")?.getAttribute("src")).toContain("c.png");
  });
});
