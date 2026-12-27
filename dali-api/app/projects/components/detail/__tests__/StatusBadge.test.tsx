import { STATUS_DOT as STATUS_DOT_CLASS } from "~/lib/status-meaning";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PROJECT_STATUS_TONES, StatusBadge } from "../StatusBadge";

describe("project StatusBadge", () => {
  it.each([
    ["Active", "active"],
    ["Paused", "waiting"],
    ["Archived", "unset"],
  ] as const)("shows %s as a grey tag with a %s dot and the same label", (status, tone) => {
    expect(PROJECT_STATUS_TONES[status]).toBe(tone);
    const html = renderToStaticMarkup(<StatusBadge status={status} />);
    expect(html).toContain(STATUS_DOT_CLASS[tone]);
    expect(html).toContain(`>${status}</span>`);
  });
});
