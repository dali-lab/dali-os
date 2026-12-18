import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PROJECT_STATUS_PILL } from "~/projects/lib/status-pill";
import { OsStatusTag } from "../../OsProjectCard";
import { StatusBadge } from "../StatusBadge";

describe("project status pill", () => {
  it.each(["Active", "Paused", "Archived"] as const)("%s renders the same shared pill in badge and tag", (status) => {
    const badge = renderToStaticMarkup(<StatusBadge status={status} />);
    const tag = renderToStaticMarkup(<OsStatusTag status={status} />);
    expect(badge).toContain(PROJECT_STATUS_PILL[status]);
    expect(tag).toContain(PROJECT_STATUS_PILL[status]);
    expect(badge).toContain(`>${status}</span>`);
  });
});
