import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EMPTY_STATE_ART } from "./art";
import { EmptyState, type EmptyStateArt } from "./EmptyState";

describe("EmptyState", () => {
  it("draws the dashed art above the message", () => {
    const html = renderToStaticMarkup(<EmptyState>Nothing here yet.</EmptyState>);
    expect(html).toContain("data-empty-state-art");
    expect(html).toContain("border-dashed");
    expect(html).toContain("Nothing here yet.");
  });

  it("renders actions only when given", () => {
    expect(renderToStaticMarkup(<EmptyState>Empty</EmptyState>)).not.toContain("<button");
    const html = renderToStaticMarkup(
      <EmptyState actions={<button type="button">Start blank</button>}>Empty</EmptyState>,
    );
    expect(html).toContain("Start blank");
  });

  it("adds the caller's className", () => {
    expect(renderToStaticMarkup(<EmptyState className="py-16">Empty</EmptyState>)).toContain("py-16");
  });

  it("renders a title above the message, and a title on its own", () => {
    const both = renderToStaticMarkup(<EmptyState title="Nothing here">Seed some terms.</EmptyState>);
    expect(both.indexOf("Nothing here")).toBeLessThan(both.indexOf("Seed some terms."));
    expect(both).toContain("data-empty-state-art");
    expect(renderToStaticMarkup(<EmptyState title="Only a title" />)).toContain("Only a title");
  });

  it("renders no text block with neither title nor message", () => {
    expect(renderToStaticMarkup(<EmptyState />)).not.toContain("<p");
  });

  it.each(["starred", "recent"] as const)("draws the %s art with its accent badge", (art) => {
    const html = renderToStaticMarkup(<EmptyState art={art}>Empty</EmptyState>);
    expect(html).toContain(`data-empty-state-art="${art}"`);
    expect(html).toContain("bg-os-accent");
    expect(html).toContain(art === "starred" ? "lucide-star" : "lucide-clock");
  });

  it("keeps the default art unmarked by a variant", () => {
    const html = renderToStaticMarkup(<EmptyState>Empty</EmptyState>);
    expect(html).toContain("data-empty-state-art");
    expect(html).not.toContain('data-empty-state-art="columns"');
    expect(html).not.toContain('data-empty-state-art="search"');
    expect(renderToStaticMarkup(<EmptyState art="default">Empty</EmptyState>)).toBe(html);
  });

  it("draws three status columns for the columns art", () => {
    const html = renderToStaticMarkup(<EmptyState art="columns" title="None" />);
    expect(html).toContain('data-empty-state-art="columns"');
    expect(html).toContain("--os-status-todo-edge");
    expect(html).toContain("--os-status-progress-edge");
    expect(html).toContain("--os-status-done-edge");
    expect(html).toContain("aria-hidden");
  });

  it("draws a card and magnifier for the search art", () => {
    const html = renderToStaticMarkup(<EmptyState art="search" title="None" />);
    expect(html).toContain('data-empty-state-art="search"');
    expect(html).toContain("border-os-accent-ink");
    expect(html).toContain("-rotate-45");
  });

  it("draws two people joined by an accent line for the pairs art", () => {
    const html = renderToStaticMarkup(<EmptyState art="pairs" title="None" />);
    expect(html).toContain('data-empty-state-art="pairs"');
    expect(html.match(/rounded-full/g)).toHaveLength(2);
    expect(html).toContain("border-os-accent-ink");
    expect(html).toContain("aria-hidden");
  });

  it.each([
    ["job", 1, 0],
    ["coffee", 0, 1],
    ["job-coffee", 1, 1],
  ] as const)("draws the %s art with its briefcase and cup", (art, briefcases, cups) => {
    const html = renderToStaticMarkup(<EmptyState art={art} title="None" />);
    expect(html).toContain(`data-empty-state-art="${art}"`);
    expect(html.match(/viewBox="0 0 36 28"/g) ?? []).toHaveLength(briefcases);
    expect(html.match(/viewBox="0 0 42 38"/g) ?? []).toHaveLength(cups);
    expect(html).toContain("aria-hidden");
  });

  it("widens the frame only for the two-icon art", () => {
    expect(renderToStaticMarkup(<EmptyState art="job-coffee" />)).toContain("w-28");
    expect(renderToStaticMarkup(<EmptyState art="job" />)).toContain("w-24");
  });
});

describe("EmptyState art library", () => {
  const keys = Object.keys(EMPTY_STATE_ART) as EmptyStateArt[];

  it.each(keys)("draws %s as hidden decoration tagged with its key", (key) => {
    const html = renderToStaticMarkup(<EmptyState art={key} />);
    expect(html).toContain(key === "default" ? "data-empty-state-art" : `data-empty-state-art="${key}"`);
    expect(html).toContain('aria-hidden="true"');
  });

  it.each(keys)("colors %s with tokens only", (key) => {
    expect(renderToStaticMarkup(<EmptyState art={key} />)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
