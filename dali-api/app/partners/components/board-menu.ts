import { ArrowDownUp, CirclePause, CircleX } from "lucide-react";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { CARD_SORTS, CARD_SORT_LABELS, type PartnerBoardPrefs } from "../lib/partner-board";

/** How the board looks to the person viewing it, in the page's ⋯ menu. */
export function boardMenuItems(prefs: PartnerBoardPrefs, onChange: (patch: Partial<PartnerBoardPrefs>) => void): PageMenuItem[] {
  return [
    {
      group: "contents",
      key: "sort",
      label: "Order cards by",
      icon: ArrowDownUp,
      rows: CARD_SORTS.map((sort) => ({
        key: `sort-${sort}`,
        label: CARD_SORT_LABELS[sort],
        checked: prefs.sort === sort,
        onSelect: () => onChange({ sort }),
      })),
    },
    {
      group: "contents",
      key: "paused",
      label: "Show paused",
      icon: CirclePause,
      checked: prefs.showPaused,
      keepOpen: true,
      onSelect: () => onChange({ showPaused: !prefs.showPaused }),
    },
    {
      group: "contents",
      key: "rejected",
      label: "Show rejected from past terms",
      icon: CircleX,
      checked: prefs.showRejectedPastTerms,
      keepOpen: true,
      onSelect: () => onChange({ showRejectedPastTerms: !prefs.showRejectedPastTerms }),
    },
  ];
}
