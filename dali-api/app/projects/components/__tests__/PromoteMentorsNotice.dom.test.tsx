// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { renderDom, click } from "~/test-utils/render";
import { PromoteMentorsNotice, useNonP3Mentors, type NonP3Mentor } from "../PromoteMentorsNotice";

const ada: NonP3Mentor = { userId: "u1", name: "Ada Lovelace", projectId: "p1" };
const alan: NonP3Mentor = { userId: "u2", name: "Alan Turing", projectId: "p2" };

describe("PromoteMentorsNotice", () => {
  it("renders nothing when nobody would be promoted", () => {
    const { container } = renderDom(
      <PromoteMentorsNotice mentors={[]} checked disabled={false} onChange={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("names each mentor who will be promoted", () => {
    const { container } = renderDom(
      <PromoteMentorsNotice mentors={[ada]} checked disabled={false} onChange={vi.fn()} />,
    );
    expect(container.textContent).toContain("Promote 1 mentor to P3");
    expect(container.textContent).toContain("Ada Lovelace is set to mentor but not P3 yet.");
  });

  it("names the project next to each mentor when finalizing every project", () => {
    const { container } = renderDom(
      <PromoteMentorsNotice
        mentors={[ada, alan]}
        projectNames={{ p1: "Atlas", p2: "Beacon" }}
        checked
        disabled={false}
        onChange={vi.fn()}
      />,
    );
    expect(container.textContent).toContain("Promote 2 mentors to P3");
    expect(container.textContent).toContain("Ada Lovelace (Atlas), Alan Turing (Beacon) are set to mentor");
  });

  it("reports unchecking", () => {
    const onChange = vi.fn();
    const { container } = renderDom(
      <PromoteMentorsNotice mentors={[ada]} checked disabled={false} onChange={onChange} />,
    );
    click(container.querySelector("input[type='checkbox']")!);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe("useNonP3Mentors", () => {
  afterEach(() => vi.unstubAllGlobals());

  function Probe(props: { open: boolean; projectId?: string; onMentors: (m: NonP3Mentor[]) => void }) {
    props.onMentors(useNonP3Mentors(props.open, "c1", props.projectId));
    return null;
  }

  async function load(projectId?: string) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ nonP3Mentors: [{ userId: "u1", firstName: "Ada", lastName: "Lovelace", projectId: "p1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    let latest: NonP3Mentor[] = [];
    await act(async () => {
      renderDom(<Probe open projectId={projectId} onMentors={(m) => (latest = m)} />);
    });
    return { fetchMock, latest };
  }

  it("scopes the list to the project being finalized", async () => {
    const { fetchMock, latest } = await load("p1");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/staffing/mentor-role?cycleId=c1&projectId=p1");
    expect(latest).toEqual([ada]);
  });

  it("asks for every project when no project is given", async () => {
    const { fetchMock } = await load();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/staffing/mentor-role?cycleId=c1");
  });

  it("does not fetch while closed", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderDom(<Probe open={false} onMentors={() => {}} />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
