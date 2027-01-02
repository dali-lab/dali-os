// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));

vi.mock("~/hiring/components/cycle-setup/ReviewerPoolCard", () => ({ ReviewerPoolCard: () => <div data-testid="pool" /> }));
vi.mock("~/hiring/components/cycle-setup/DomainRosterCard", () => ({
  DomainRosterCard: ({ title, description, people }: { title: string; description: string; people: { name: string }[] }) => (
    <div data-testid={`roster-${title}`}>
      <p>{description}</p>
      {people.map((p) => (
        <span key={p.name}>{p.name}</span>
      ))}
    </div>
  ),
}));

import { act } from "react";
import { click, getButton, renderDom } from "~/test-utils/render";
import { ReviewTab } from "../ReviewTab";

type Props = Parameters<typeof ReviewTab>[0];

const cycle = {
  id: "c1",
  generalRubricVersionId: "rubric-1" as string | null,
  applicants: "Students",
  domains: [
    { domainId: "d1", domain: { name: "Design", displayName: null } },
    { domainId: "d2", domain: { name: "Web", displayName: null } },
  ],
};

function mount(over: Partial<Props> & { memberSetup?: object | null; cycleOver?: object } = {}) {
  const { memberSetup = null, cycleOver, ...rest } = over;
  const data = {
    cycle: { ...cycle, ...cycleOver },
    memberSetup,
    phaseStatusByDomain: { d1: { reviews: { assigned: 3, submitted: 2 } }, d2: { reviews: { assigned: 0, submitted: 0 } } },
  } as unknown as Props["data"];
  return renderDom(
    <ReviewTab
      data={data}
      cycleStatus="UnderReview"
      members={[]}
      reviewers={[]}
      interviewers={[]}
      interviewWindowSet={false}
      viewRoundId="interview-1"
      hasInterviews={false}
      onAddReviewer={vi.fn()}
      onRemoveReviewer={vi.fn()}
      onAddInterviewer={vi.fn()}
      onRemoveInterviewer={vi.fn()}
      onReviewersAssigned={vi.fn()}
      {...rest}
    />,
  );
}

describe("ReviewTab", () => {
  it("lists reviewers by name with the per-domain review progress", () => {
    const { container } = mount({
      reviewers: [{ id: "r1", user: { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu" }, domain: { id: "d1", name: "Design" } }],
    });
    expect(container.querySelector('[data-testid="roster-Reviewers"]')?.textContent).toContain("Ada Lovelace");
    expect(container.textContent).toContain("2 of 3 submitted");
    expect(container.textContent).toContain("No reviews assigned");
  });

  it("shows the reviewer pool instead of the roster on member cycles", () => {
    const { container } = mount({ memberSetup: { reviewerPool: [], members: [] } });
    expect(container.querySelector('[data-testid="pool"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="roster-Reviewers"]')).toBeNull();
  });

  it("shows the interviewer roster only when the cycle has interviews", () => {
    const without = mount();
    expect(without.container.querySelector('[data-testid="roster-Interviewers"]')).toBeNull();
    without.unmount();
    const withInterviews = mount({ hasInterviews: true });
    expect(withInterviews.container.querySelector('[data-testid="roster-Interviewers"]')?.textContent).toContain(
      "Free time shows once the interview window is set.",
    );
  });

  it("counts interviewers with free time once the window is set", () => {
    const interviewers = [
      { id: "i1", userId: "u1", domainId: "d1", user: { firstName: "Alan", lastName: "Turing", daliEmail: null, photoUrl: null }, domain: { id: "d1", name: "Design" }, availabilityHours: 4 },
      { id: "i2", userId: "u2", domainId: "d1", user: { firstName: "Edsger", lastName: "Dijkstra", daliEmail: null, photoUrl: null }, domain: { id: "d1", name: "Design" }, availabilityHours: 0 },
    ];
    const { container } = mount({ hasInterviews: true, interviewWindowSet: true, interviewers });
    expect(container.querySelector('[data-testid="roster-Interviewers"]')?.textContent).toContain("1 of 2 have free time on their calendar.");
  });
});

describe("Assign reviewers", () => {
  const reviewers = [
    { id: "r1", user: { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: null }, domain: { id: "d1", name: "Design" } },
  ];
  const fetchMock = vi.fn();
  const reply = (status: number, body: object) => Promise.resolve(Response.json(body, { status }));

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function assign(over: Parameters<typeof mount>[0] = {}) {
    const onReviewersAssigned = vi.fn();
    const { container } = mount({ reviewers, onReviewersAssigned, ...over });
    click(getButton(container, "Assign reviewers"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return { container, onReviewersAssigned };
  }

  it("assigns every domain, adds up the reviews and refreshes progress", async () => {
    fetchMock.mockImplementationOnce(() => reply(200, { assigned: 3 })).mockImplementationOnce(() => reply(200, { assigned: 1 }));
    const { onReviewersAssigned } = await assign();
    expect(fetchMock.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
      ["POST", "/api/hiring/cycles/c1/domains/d1/auto-assign"],
      ["POST", "/api/hiring/cycles/c1/domains/d2/auto-assign"],
    ]);
    expect(toast.success).toHaveBeenCalledWith("4 reviews assigned.");
    expect(onReviewersAssigned).toHaveBeenCalledOnce();
  });

  it("says when there was nothing left to assign", async () => {
    fetchMock.mockImplementation(() => reply(200, { assigned: 0 }));
    const { onReviewersAssigned } = await assign();
    expect(toast.info).toHaveBeenCalledWith("No new reviews to assign.");
    expect(onReviewersAssigned).not.toHaveBeenCalled();
  });

  it("names the domain that failed and still counts and refreshes the rest", async () => {
    fetchMock
      .mockImplementationOnce(() => reply(400, { error: "No reviewers assigned to this domain" }))
      .mockImplementationOnce(() => reply(200, { assigned: 1 }));
    const { onReviewersAssigned } = await assign();
    expect(toast.error).toHaveBeenCalledWith("1 review assigned. Design: No reviewers assigned to this domain");
    expect(toast.success).not.toHaveBeenCalled();
    expect(onReviewersAssigned).toHaveBeenCalledOnce();
  });

  it("is busy while it runs and usable again after", async () => {
    let finish!: (r: Response) => void;
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((r) => (finish = r)))
      .mockImplementationOnce(() => reply(200, { assigned: 0 }));
    const { container } = await assign();
    expect(getButton(container, "Assign reviewers").disabled).toBe(true);
    await act(async () => {
      finish(Response.json({ assigned: 1 }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(getButton(container, "Assign reviewers").disabled).toBe(false);
  });

  it("works while applications are still open", async () => {
    fetchMock.mockImplementation(() => reply(200, { assigned: 1 }));
    await assign({ cycleStatus: "Open" });
    expect(toast.success).toHaveBeenCalledWith("2 reviews assigned.");
  });

  it("uses the reviewer pool on member cycles", async () => {
    fetchMock.mockImplementation(() => reply(200, { assigned: 2 }));
    await assign({ reviewers: [], memberSetup: { reviewerPool: [{ userId: "u1", displayName: "Ada" }], members: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(["Draft", "Completed"])("is hidden on a %s cycle", (cycleStatus) => {
    const { container } = mount({ reviewers, cycleStatus });
    expect(container.textContent).not.toContain("Assign reviewers");
  });

  it.each([
    ["there are no reviewers", { reviewers: [] }],
    ["the member pool is empty", { memberSetup: { reviewerPool: [], members: [] } }],
    ["the general rubric is missing", { cycleOver: { generalRubricVersionId: null } }],
    ["the cycle has no domains", { cycleOver: { domains: [] } }],
  ])("does nothing when %s", async (_why, over) => {
    const { container } = await assign(over);
    expect(getButton(container, "Assign reviewers").getAttribute("aria-disabled")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
