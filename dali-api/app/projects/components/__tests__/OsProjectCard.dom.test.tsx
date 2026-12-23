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

describe("OsProjectCard partner line", () => {
  it("shows the partner's initials when it has no logo", () => {
    const { container } = mount([{ name: "Acme Labs", logoUrl: null }]);
    expect(container.textContent).toContain("AL");
    expect(container.textContent).toContain("Acme Labs");
    expect(container.querySelectorAll("img[src='https://example.com/logo.png']")).toHaveLength(0);
  });

  it("shows the partner's logo when it has one", () => {
    const { container } = mount([{ name: "Acme Labs", logoUrl: "https://example.com/logo.png" }]);
    expect(container.querySelector("img[src='https://example.com/logo.png']")).not.toBeNull();
    expect(container.textContent).not.toContain("AL");
  });

  it("says no partners when there are none", () => {
    const { container } = mount([]);
    expect(container.textContent).toContain("No partners");
  });
});
