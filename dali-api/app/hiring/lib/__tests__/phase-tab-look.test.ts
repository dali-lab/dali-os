import { describe, expect, it } from "vitest";
import { ClipboardList, ListOrdered, Mail, Mic, Scale, SlidersHorizontal } from "lucide-react";
import { buildPhaseTabs } from "../cycle-phase-tabs";
import { STANDARD_TIMELINE } from "../cycle-timeline";
import { phaseTabLook } from "../phase-tab-look";

const tabs = buildPhaseTabs(STANDARD_TIMELINE, { hasChallenges: false }, {}, null);

describe("phaseTabLook", () => {
  it("names each phase with its own icon", () => {
    expect(phaseTabLook(tabs).map((l) => l.icon)).toEqual([SlidersHorizontal, ClipboardList, ListOrdered, Mic, Scale, Mail]);
  });

  it("marks done, overdue and current phases, and leaves an upcoming one plain", () => {
    const statuses = ["done", "overdue", "current", "upcoming"] as const;
    const marked = phaseTabLook(statuses.map((status, i) => ({ ...tabs[i], status })));
    expect(marked.map((l) => l.mark)).toEqual(["done", "overdue", "current", undefined]);
  });
});
