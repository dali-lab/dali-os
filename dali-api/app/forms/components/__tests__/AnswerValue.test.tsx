import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerValue } from "../AnswerValue";
import { ResponsesEmptyState } from "../ResponsesEmptyState";

const html = (props: Parameters<typeof AnswerValue>[0]) => renderToStaticMarkup(createElement(AnswerValue, props));

describe("AnswerValue", () => {
  it("shows one dash for a blank answer", () => {
    expect(html({ value: "" })).toBe("<span>—</span>");
    expect(html({ value: "   " })).toBe("<span>—</span>");
  });

  it("gives every file its own link through the upload route, by name", () => {
    const out = html({
      value: "a.pdf, b.pdf",
      files: [
        { name: "a.pdf", key: "uploads/x/aaa-a.pdf" },
        { name: "b.pdf", key: "uploads/x/bbb-b.pdf" },
      ],
    });
    expect(out.match(/<a /g)).toHaveLength(2);
    expect(out).toContain('href="/api/upload/raw?key=uploads%2Fx%2Faaa-a.pdf"');
    expect(out).toContain(">a.pdf</a>");
    expect(out).not.toContain("aaa-a.pdf</");
  });

  it("uses a given href, or no link when it is null", () => {
    expect(html({ value: "", files: [{ name: "a.pdf", key: "k", href: "https://s3.example.com/a" }] })).toContain(
      'href="https://s3.example.com/a"',
    );
    const plain = html({ value: "", files: [{ name: "a.pdf", key: "k", href: null }] });
    expect(plain).not.toContain("<a ");
    expect(plain).toContain("a.pdf");
  });

  it("links web addresses and leaves other url text alone", () => {
    expect(html({ value: "https://github.com/x/y", kind: "url" })).toContain('href="https://github.com/x/y"');
    expect(html({ value: "javascript:alert(1)", kind: "url" })).not.toContain("<a ");
  });

  it("draws skills as a rating grid", () => {
    const out = html({ value: "React: 4\nGo: 2", kind: "skills" });
    expect(out).toContain("React");
    expect(out).toContain(">4<");
    expect(out).toContain(">2<");
  });
});

describe("ResponsesEmptyState", () => {
  it("says there are no responses yet", () => {
    const out = renderToStaticMarkup(createElement(ResponsesEmptyState));
    expect(out).toContain("No responses yet");
    expect(out).toContain('data-empty-state-art="answer-card"');
  });

  it("offers Clear filters when a filtered list is empty", () => {
    const out = renderToStaticMarkup(createElement(ResponsesEmptyState, { filtered: true, onClear: () => {} }));
    expect(out).toContain("No responses match");
    expect(out).toContain('data-empty-state-art="search"');
    expect(out).toContain("Clear filters");
  });
});
