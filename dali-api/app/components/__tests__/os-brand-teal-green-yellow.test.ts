import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("status meanings use the os status tokens", () => {
  it.each([
    ["education/components/manage/OverviewTab.tsx", "text-os-green"],
    ["members/components/ComplianceBlock.tsx", 'tone={ce.compliant ? "success" : "warning"}'],
    ["components/ui/Notice.tsx", "text-os-green"],
    ["members/components/MemberProfileView.tsx", '"bg-os-green"'],
    ["admin/components/PayrollUploadModal.tsx", "text-os-green"],
    ["projects/components/FinalizeModal.tsx", 'size-icon-sm text-os-green" aria-hidden />\n              {savedNote}'],
  ])("%s marks success with os-green", (file, needle) => {
    expect(read(file)).toContain(needle);
  });

  it("draws unread counts in the accent with the on-accent label", () => {
    expect(read("email/components/UnreadBadge.tsx")).toContain("bg-os-accent px-1.5");
    expect(read("email/components/UnreadBadge.tsx")).toContain("text-os-on-accent");
  });
});

// Links, selection, loaders and progress: the accent. Category colours
// (priority P2, achievement kinds, partner-visible audience teal, portal
// domain rotation, classic status palettes) are intentionally not listed.
describe("interactive chrome uses the os accent", () => {
  it.each([
    "components/settings/CalendarSettingsBlock.tsx",
    "components/doc/schema/mention.tsx",
    "components/NavigationProgress.tsx",
    "routes/attendance.tsx",
    "partners/routes/partner.home.tsx",
  ])("%s uses no brand teal, green or yellow", (file) => {
    expect(read(file)).not.toMatch(/accent-(teal|green|yellow)(?!-light)|grad-teal/);
  });
});
