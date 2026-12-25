import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ActivityEmpty,
  AiUsageEmpty,
  AnalyticsEmpty,
  FeatureFlagsEmpty,
  GamesEmpty,
  JobsEmpty,
  OutboundEmpty,
  PayrollEmpty,
  ReconcileEmpty,
  SecurityEmpty,
  ServiceAccountsEmpty,
  SiteUsersEmpty,
} from "../AdminEmptyStates";

const art = (key: string) => `data-empty-state-art="${key}"`;

describe("admin empty states", () => {
  it.each([
    [<GamesEmpty key="g" />, "bar-chart", "No tunnel runs in this range"],
    [<ServiceAccountsEmpty key="s" onNew={() => {}} />, "card-plus", "New service account"],
    [<ReconcileEmpty key="r" onUpload={() => {}} />, "statement-upload", "Upload CSV"],
  ])("draws %#: a picture, a title and its action", (node, drawing, text) => {
    const html = renderToStaticMarkup(node);
    expect(html).toContain(art(drawing));
    expect(html).toContain(text);
  });

  it("draws the bar chart on analytics", () => {
    const html = renderToStaticMarkup(<AnalyticsEmpty title="No pageviews in this range">Body</AnalyticsEmpty>);
    expect(html).toContain(art("bar-chart"));
    expect(html).toContain("No pageviews in this range");
  });

  it("draws the timesheet on payroll", () => {
    expect(renderToStaticMarkup(<PayrollEmpty title="No pay periods for this term" />)).toContain(art("timesheet"));
  });

  it("draws the repeat loop on jobs", () => {
    const html = renderToStaticMarkup(<JobsEmpty />);
    expect(html).toContain(art("repeat-loop"));
    expect(html).toContain("No jobs registered");
  });

  it("shows a search state when no job matches the search or filter", () => {
    const html = renderToStaticMarkup(<JobsEmpty filtered />);
    expect(html).toContain("data-no-results");
    expect(html).toContain("No jobs match");
  });

  it("separates empty and filtered outbound messages", () => {
    const empty = renderToStaticMarkup(<OutboundEmpty filtered={false} filterLabel="failed" />);
    expect(empty).toContain(art("paper-plane"));
    expect(empty).toContain("No failed messages");
    const filtered = renderToStaticMarkup(<OutboundEmpty filtered />);
    expect(filtered).toContain("data-no-results");
    expect(filtered).toContain("No messages match");
  });

  it("separates no flags from no match", () => {
    expect(renderToStaticMarkup(<FeatureFlagsEmpty hasFlags={false} query="" />)).toContain(art("toggles"));
    const html = renderToStaticMarkup(<FeatureFlagsEmpty hasFlags query="wallet" />);
    expect(html).toContain("data-no-results");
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
    expect(renderToStaticMarkup(<ActivityEmpty anyFilter />)).toContain("data-no-results");
  });

  it("separates site users empty from filtered", () => {
    expect(renderToStaticMarkup(<SiteUsersEmpty filtered={false} />)).toContain(art("people-row"));
    expect(renderToStaticMarkup(<SiteUsersEmpty filtered />)).toContain("data-no-results");
  });
});
