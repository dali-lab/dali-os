import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";

const html = (el: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);

describe("SectionHeading", () => {
  it("is an h2 with the title alone by default", () => {
    const out = html(<SectionHeading title="Recent activity" id="recent" />);
    expect(out).toMatch(/<h2 id="recent"[^>]*>Recent activity<\/h2>/);
    expect(out).not.toContain("<a");
  });

  it("can be an h3 under another heading", () => {
    expect(html(<SectionHeading title="Plan" level={3} />)).toMatch(/<h3[^>]*>Plan<\/h3>/);
  });

  it("shows a count, zero included, and a hint beside the title", () => {
    const out = html(<SectionHeading title="All agreements" count={0} hint="26S" />);
    expect(out).toContain(">0</span>");
    expect(out).toContain(">26S</span>");
  });

  it("links to another page in accent ink, and keeps actions as given", () => {
    const out = html(<SectionHeading title="Email senders" link={{ label: "Configure", to: "/admin/x" }} actions={<button>Edit</button>} />);
    expect(out).toMatch(/<a class="[^"]*text-os-accent-ink[^"]*" href="\/admin\/x"[^>]*>Configure<\/a>/);
    expect(out).toContain("<button>Edit</button>");
  });
});
