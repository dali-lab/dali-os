import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ALL_PROJECTS, WHOLE_LAB, audienceValue, type Audience } from "~/core/lib/milestones";
import { AudienceTrigger, audienceOptions, type Owner } from "../AudiencePicker";

const people = (n: number): Owner[] =>
  Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `Person ${i}`, photoUrl: i % 2 ? null : `https://img/${i}.png` }));
const none: Audience = { ownerIds: [], groupIds: [], projectIds: [], allProjects: false };
const count = (html: string, needle: string) => html.split(needle).length - 1;

const trigger = (audience: Audience, chosen: { people?: Owner[]; groups?: { id: string; name: string }[]; projects?: { id: string; name: string }[] } = {}) =>
  renderToStaticMarkup(
    <AudienceTrigger
      audience={audience}
      people={chosen.people ?? []}
      groups={chosen.groups ?? []}
      projects={chosen.projects ?? []}
      open={false}
    />,
  );

describe("audience options", () => {
  const base = {
    people: [{ id: "a", name: "Ada", photoUrl: null }],
    groups: [{ id: "g", name: "Design" }],
    projects: [{ id: "p", name: "Wiki" }],
  };

  it("lists whole lab, all projects, projects, groups, then people", () => {
    const options = audienceOptions({ ...base, withProjects: true });
    expect(options.map((o) => o.value)).toEqual([
      WHOLE_LAB,
      ALL_PROJECTS,
      audienceValue.project("p"),
      audienceValue.group("g"),
      audienceValue.owner("a"),
    ]);
  });

  it("tells whole lab and all projects apart", () => {
    const [lab, all] = audienceOptions({ ...base, withProjects: true });
    expect(lab!.label).toBe("Whole lab");
    expect(lab!.description).toBe("Everyone in the lab");
    expect(all!.label).toBe("All projects");
    expect(all!.description).toBe("Shows on every project's timeline");
  });

  it("starts each kind with a divider", () => {
    const options = audienceOptions({ ...base, withProjects: true });
    expect(options.filter((o) => o.separatorBefore).map((o) => o.label)).toEqual(["Wiki", "Design", "Ada"]);
  });

  it("leaves projects out for plan items", () => {
    const values = audienceOptions({ ...base, withProjects: false }).map((o) => o.value);
    expect(values).not.toContain(ALL_PROJECTS);
    expect(values).not.toContain(audienceValue.project("p"));
    expect(values).toContain(audienceValue.group("g"));
  });
});

describe("AudienceTrigger", () => {
  it("reads as the whole lab when nothing is assigned", () => {
    const html = trigger(none);
    expect(html).toContain("Whole lab");
    expect(html).not.toContain("<img");
  });

  it("reads as all projects, apart from the whole lab", () => {
    const html = trigger({ ...none, allProjects: true });
    expect(html).toContain("All projects");
    expect(html).not.toContain("Whole lab");
  });

  it("names a single project or group", () => {
    expect(trigger({ ...none, projectIds: ["p"] }, { projects: [{ id: "p", name: "Wiki" }] })).toContain("Wiki");
    expect(trigger({ ...none, groupIds: ["g"] }, { groups: [{ id: "g", name: "Design" }] })).toContain("Design");
  });

  it("shows one owner's photo and name", () => {
    const html = trigger({ ...none, ownerIds: ["u0"] }, { people: people(1) });
    expect(html).toContain('src="https://img/0.png"');
    expect(html).toContain("Person 0");
  });

  it("stacks up to three avatars and counts the rest", () => {
    const p = people(20);
    const html = trigger({ ...none, ownerIds: p.map((x) => x.id) }, { people: p });
    expect(count(html, "-ml-1.5")).toBe(3);
    expect(html).toContain("+17");
    expect(html).toContain("20 people");
  });

  it("sums up a mix of kinds and lists every name on hover", () => {
    const html = trigger(
      { ownerIds: ["u0"], groupIds: ["g1", "g2"], projectIds: [], allProjects: true },
      { people: people(1), groups: [{ id: "g1", name: "Design" }, { id: "g2", name: "Dev" }] },
    );
    expect(html).toContain("All projects · 2 groups · Person 0");
    expect(html).toContain('title="All projects, Design, Dev, Person 0"');
  });
});
