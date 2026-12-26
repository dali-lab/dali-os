// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { OsProjectCard, type OsProjectCardProject } from "../OsProjectCard";

const base: OsProjectCardProject = {
  id: "p1",
  name: "Sample Project",
  iconEmoji: null,
  status: "Active",
  firstTermCode: "26F",
  imageUrl: null,
  partners: [],
  showcaseStatus: null,
};

function mount(partners: OsProjectCardProject["partners"]) {
  return renderDom(
    <MemoryRouter>
      <OsProjectCard project={{ ...base, partners }} />
    </MemoryRouter>,
  );
}

describe("OsProjectCard", () => {
  const facts = (partners: OsProjectCardProject["partners"]) => mount(partners).container.querySelector("p")!.textContent;

  it("says its partners and first term in one line", () => {
    expect(facts([{ name: "Acme Labs", logoUrl: null }, { name: "Tuck", logoUrl: null }])).toBe("Acme Labs, Tuck, 26F");
    expect(facts([])).toBe("No partners, 26F");
  });

  it("keeps its status beside the name, never on the picture", () => {
    const { container } = mount([]);
    const [cover, body] = [...container.querySelector("article")!.children];
    expect(cover.textContent).not.toContain("Active");
    expect(body.textContent).toContain("Active");
  });

  it("is one link", () => {
    const links = mount([]).container.querySelectorAll("a");
    expect([...links].map((a) => a.getAttribute("href"))).toEqual(["/projects/p1"]);
  });
});
