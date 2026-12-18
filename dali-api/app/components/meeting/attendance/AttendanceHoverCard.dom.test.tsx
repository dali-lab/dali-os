// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { PanelRow } from "./types";

const tooltipProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("~/components/ui/floating", () => ({
  Tooltip: (props: Record<string, unknown> & { children: unknown }) => {
    tooltipProps.push(props);
    return props.children;
  },
}));

import { AttendanceHoverCard } from "./AttendanceHoverCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row: PanelRow = {
  userId: "ava",
  name: "Ava Brooks",
  photoUrl: null,
  optional: false,
  status: "Here",
  late: false,
  reason: null,
  source: "Marker",
  markedByUserId: null,
  markedByName: null,
  markedAfterMeeting: false,
  checkedInAt: null,
  arrivedAt: null,
  markedAt: null,
  lastChange: null,
  before: null,
};

describe("AttendanceHoverCard", () => {
  it("opens beside the name, then on the other side, before covering the rows below", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <AttendanceHoverCard row={row} startIso="2026-12-17T20:00:00.000Z">
          <span>Ava Brooks</span>
        </AttendanceHoverCard>,
      ),
    );
    const props = tooltipProps.at(-1)!;
    expect(props.placement).toBe("right-start");
    expect(props.fallbackPlacements).toEqual(["left-start", "bottom-start", "top-start"]);
    expect(props.collisionBoundary).toBeTypeOf("function");
    act(() => root.unmount());
  });
});
