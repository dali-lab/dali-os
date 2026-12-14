import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ActivityEmpty,
  AiUsageEmpty,
  AnalyticsEmpty,
  FeatureFlagsEmpty,
  JobsEmpty,
  OutboundEmpty,
  PayrollEmpty,
  SecurityEmpty,
  SiteUsersEmpty,
} from "../AdminEmptyStates";

const art = (key: string) => `data-empty-state-art="${key}"`;

describe("admin empty states", () => {
  it("draws the bar chart on analytics", () => {
    const html = renderToStaticMarkup(<AnalyticsEmpty title="No pageviews in this range">Body</AnalyticsEmpty>);
    expect(html).toContain(art("bar-chart"));
    expect(html).toContain("No pageviews in this range");
  });

  it("draws the timesheet on payroll and lets a filtered view use search", () => {
    expect(renderToStaticMarkup(<PayrollEmpty title="No pay periods for this term" />)).toContain(art("timesheet"));
    expect(renderToStaticMarkup(<PayrollEmpty art="search" title="No rows match" />)).toContain(art("search"));
  });

  it("draws the repeat loop on jobs", () => {
    const html = renderToStaticMarkup(<JobsEmpty />);
    expect(html).toContain(art("repeat-loop"));
    expect(html).toContain("No jobs registered");
  });

  it("shows a search state when no job matches the search or filter", () => {
    const html = renderToStaticMarkup(<JobsEmpty filtered />);
    expect(html).toContain(art("search"));
    expect(html).toContain("No jobs match");
  });

  it("separates empty and filtered outbound messages", () => {
    const empty = renderToStaticMarkup(<OutboundEmpty filtered={false} filterLabel="failed" />);
    expect(empty).toContain(art("paper-plane"));
    expect(empty).toContain("No failed messages");
    const filtered = renderToStaticMarkup(<OutboundEmpty filtered />);
    expect(filtered).toContain(art("search"));
    expect(filtered).toContain("No messages match this filter");
  });

  it("separates no flags from no match", () => {
    expect(renderToStaticMarkup(<FeatureFlagsEmpty hasFlags={false} query="" />)).toContain(art("toggles"));
    const html = renderToStaticMarkup(<FeatureFlagsEmpty hasFlags query="wallet" />);
    expect(html).toContain(art("search"));
    expect(html).toContain("No flags match");
  });

  it("draws the sparkle meter on AI usage", () => {
    expect(renderToStaticMarkup(<AiUsageEmpty />)).toContain(art("sparkle-meter"));
  });

  it("draws the shield on security rules", () => {
    const html = renderToStaticMarkup(<SecurityEmpty kind="trust" title="No trusted networks" />);
    expect(html).toContain(art("shield-check"));
    expect(html).toContain("No trusted networks");
  });

  it("separates activity empty from filtered", () => {
    expect(renderToStaticMarkup(<ActivityEmpty anyFilter={false} />)).toContain(art("recent"));
    expect(renderToStaticMarkup(<ActivityEmpty anyFilter />)).toContain(art("search"));
  });

  it("separates site users empty from filtered", () => {
    expect(renderToStaticMarkup(<SiteUsersEmpty filtered={false} />)).toContain(art("people-row"));
    expect(renderToStaticMarkup(<SiteUsersEmpty filtered />)).toContain(art("search"));
  });
});
