import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { STATUS_DOT, type StatusMeaning } from "~/lib/status-meaning";
import { Pill, StatusTag } from "./Pill";
import { Pill as AdminPill } from "~/admin/components/console-ui";
import { HiringStatusPill } from "~/hiring/components/HiringStatusPill";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";

const MEANINGS = Object.keys(STATUS_DOT) as StatusMeaning[];

describe("Pill", () => {
  it.each(MEANINGS)("draws a %s dot on a grey tag, with the name in full text color", (dot) => {
    const html = renderToStaticMarkup(<Pill dot={dot}>Label</Pill>);
    expect(html).toContain(STATUS_DOT[dot]);
    expect(html).toContain("bg-os-tag");
    expect(html).toContain("text-foreground");
    expect(html).toContain("Label");
  });

  it("hides the dot from screen readers, which read the name", () => {
    expect(renderToStaticMarkup(<Pill dot="done">Done</Pill>)).toContain("aria-hidden");
  });

  it("is a plain label without a dot", () => {
    expect(renderToStaticMarkup(<Pill>Label</Pill>)).not.toContain("data-meaning");
  });
});

describe("StatusTag", () => {
  it("picks the dot from the word", () => {
    const html = renderToStaticMarkup(<StatusTag word="In review" />);
    expect(html).toContain('data-meaning="waiting"');
    expect(html).toContain("In review");
  });

  it("shows other text with the word's dot", () => {
    const html = renderToStaticMarkup(<StatusTag word="Paid">Paid Mar 3</StatusTag>);
    expect(html).toContain('data-meaning="done"');
    expect(html).toContain("Paid Mar 3");
  });
});

describe("admin Pill", () => {
  it.each([
    ["ok", "done"],
    ["warn", "waiting"],
    ["bad", "stopped"],
    ["idle", "unset"],
    ["active", "active"],
  ] as const)("maps %s to %s", (tone, meaning) => {
    expect(renderToStaticMarkup(<AdminPill tone={tone}>Label</AdminPill>)).toContain(`data-meaning="${meaning}"`);
  });

  it("renders no dot without a tone", () => {
    expect(renderToStaticMarkup(<AdminPill>Label</AdminPill>)).not.toContain("data-meaning");
  });
});

describe("HiringStatusPill", () => {
  it.each(Object.entries(HIRING_STATUS))("shows the label and dot for %s", (status, { label, dot }) => {
    const html = renderToStaticMarkup(<HiringStatusPill status={status} />);
    expect(html).toContain(label);
    expect(html).toContain(`data-meaning="${dot}"`);
  });

  it("shows an unknown status as its own text", () => {
    expect(renderToStaticMarkup(<HiringStatusPill status="Mystery" />)).toContain("Mystery");
  });
});
