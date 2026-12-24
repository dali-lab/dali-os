// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const revalidate = vi.fn();
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate, state: "idle" }) }));
vi.mock("~/mentorship/components/PairingReviewPanel", () => ({
  PairingReviewPanel: ({ projectId }: { projectId: string }) => <div data-testid="pairings">{projectId}</div>,
}));
import { renderDom, getButton, click } from "~/test-utils/render";
import type { FinalizeStatus } from "../../lib/staffing-board";
import { FinalizeAllModal } from "../FinalizeAllModal";

const status = (over: Partial<FinalizeStatus>): FinalizeStatus => ({
  label: "Not finalized",
  dot: "neutral",
  blocked: null,
  due: true,
  finalized: false,
  ...over,
});
const projects = [
  { id: "p1", name: "Atlas", status: status({}) },
  { id: "p2", name: "Beacon", status: status({ label: "1 change to finalize", dot: "warning" }) },
  { id: "p3", name: "Comet", status: status({ due: false, blocked: "Accept or remove Ada Lovelace to finalize" }) },
  { id: "p4", name: "Delta", status: status({ label: "Finalized", dot: "success", due: false, finalized: true }) },
];

const ok = (message = "1 confirmed") => ({ status: "ok", message });
let nonP3Mentors: { userId: string; firstName: string; lastName: string; projectId: string }[];
let finalizeResponse: () => Response;
const fetchMock = vi.fn();
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const postBody = () => JSON.parse(posts()[0][1].body);

beforeEach(() => {
  revalidate.mockReset();
  nonP3Mentors = [];
  finalizeResponse = () => Response.json({ projects: [] });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? finalizeResponse() : Response.json({ nonP3Mentors }),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function mount(onClose = vi.fn()) {
  await act(async () => {
    renderDom(
      <FinalizeAllModal open onClose={onClose} cycleId="cyc-1" termId="term-1" termCode="27W" projects={projects} />,
    );
  });
  return onClose;
}

const box = (label: string) =>
  [...document.body.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith(label))!
    .querySelector<HTMLInputElement>("input")!;
const press = (label: string) => act(async () => getButton(document.body, label).click());
const text = () => document.body.textContent ?? "";

describe("FinalizeAllModal picking projects", () => {
  it("ticks projects with something to finalize, and can't tick a blocked one", async () => {
    await mount();
    expect(["Atlas", "Beacon", "Comet", "Delta"].map((n) => box(n).checked)).toEqual([true, true, false, false]);
    expect(box("Comet").disabled).toBe(true);
    expect(box("Delta").disabled).toBe(false);
    expect(text()).toContain("Accept or remove Ada Lovelace to finalize");
  });

  it("finalizes only the ticked projects, with assignments always on", async () => {
    await mount();
    click(box("Beacon"));
    click(box("Delta"));
    click(box("Post the team to Slack"));
    await press("Finalize 2 projects");
    expect(postBody()).toEqual({
      cycleId: "cyc-1",
      projectIds: ["p1", "p4"],
      automations: ["assignments", "slack"],
      promoteMentors: false,
    });
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("can't run with nothing ticked", async () => {
    await mount();
    click(box("Atlas"));
    click(box("Beacon"));
    expect(getButton(document.body, "Finalize 0 projects").disabled).toBe(true);
  });

  it("names only mentors on ticked projects, and promotes no one else", async () => {
    nonP3Mentors = [
      { userId: "u1", firstName: "Grace", lastName: "Hopper", projectId: "p1" },
      { userId: "u2", firstName: "Alan", lastName: "Turing", projectId: "p4" },
    ];
    await mount();
    expect(text()).toContain("Grace Hopper (Atlas)");
    expect(text()).not.toContain("Alan Turing");
    click(box("Atlas"));
    expect(text()).not.toContain("Grace Hopper");
    await press("Finalize 1 project");
    expect(postBody().promoteMentors).toBe(false);
  });

  it("promotes the named mentors unless unticked", async () => {
    nonP3Mentors = [{ userId: "u1", firstName: "Grace", lastName: "Hopper", projectId: "p1" }];
    await mount();
    await press("Finalize 2 projects");
    expect(postBody().promoteMentors).toBe(true);
  });

  it("keeps the picks and shows the reason when the request is refused", async () => {
    finalizeResponse = () => Response.json({ error: "Not allowed" }, { status: 403 });
    await mount();
    await press("Finalize 2 projects");
    expect(document.body.querySelector("[role='alert']")!.textContent).toBe("Not allowed");
    expect(box("Atlas").checked).toBe(true);
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe("FinalizeAllModal results", () => {
  it("lists each step per project and counts the ones that didn't finish", async () => {
    finalizeResponse = () =>
      Response.json({
        projects: [
          { projectId: "p1", results: { results: { assignments: ok("3 confirmed"), slack: ok("Posted") } } },
          {
            projectId: "p2",
            results: { results: { assignments: ok(), slack: { status: "error", message: "Name taken" } } },
          },
        ],
      });
    const onClose = await mount();
    await press("Finalize 2 projects");
    expect(text()).toContain("2 projects finalized");
    expect(text()).toContain("1 step didn't finish.");
    expect(document.body.querySelector("[data-status='error']")!.textContent).toBe("SlackName taken");
    click(getButton(document.body, "Done"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("doesn't count a project that failed as finalized, or offer its pairings", async () => {
    finalizeResponse = () =>
      Response.json({
        projects: [
          { projectId: "p1", results: { results: { assignments: ok() } } },
          { projectId: "p2", error: "Accept or remove Ada first." },
        ],
      });
    await mount();
    await press("Finalize 2 projects");
    expect(text()).toContain("1 of 2 projects finalized");
    expect(text()).toContain("Accept or remove Ada first.");
    expect(document.body.querySelector("[data-testid='pairings']")!.textContent).toBe("p1");
    expect(document.body.querySelector("[aria-label='Next project']")).toBeNull();
  });

  it("steps through the pairings of each finalized project", async () => {
    finalizeResponse = () =>
      Response.json({
        projects: ["p1", "p2"].map((projectId) => ({ projectId, results: { results: { assignments: ok() } } })),
      });
    await mount();
    await press("Finalize 2 projects");
    expect(text()).toContain("Mentor pairings for Atlas");
    click(document.body.querySelector("[aria-label='Next project']")!);
    expect(text()).toContain("Mentor pairings for Beacon");
    expect(document.body.querySelector("[data-testid='pairings']")!.textContent).toBe("p2");
  });
});
