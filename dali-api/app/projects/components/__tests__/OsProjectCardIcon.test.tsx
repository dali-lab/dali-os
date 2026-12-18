import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { OsProjectCard } from "../OsProjectCard";

const base = { id: "p", name: "Alpha", status: "Active" as const, firstTermCode: null, imageUrl: null, partners: [], showcaseStatus: null };
const render = (iconEmoji: string | null) =>
  renderToStaticMarkup(<MemoryRouter><OsProjectCard project={{ ...base, iconEmoji }} /></MemoryRouter>);

describe("OsProjectCard icon", () => {
  it("renders no folder glyph without a custom emoji", () => {
    expect(render(null)).not.toContain("lucide-folder-kanban");
  });
  it("still renders a custom emoji", () => {
    expect(render("🚀")).toContain("🚀");
  });
});
