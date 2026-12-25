// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom } from "~/test-utils/render";
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { VersionList, nextVersionNumber } from "../VersionList";

const by = { firstName: "Ada", lastName: "Lovelace" };
const versions = [
  { id: "v1", versionNumber: 1, createdAt: "2026-09-01T12:00:00Z", createdBy: by },
  { id: "v2", versionNumber: 2, createdAt: "2026-09-02T12:00:00Z", createdBy: null },
];
const rows = (el: ParentNode) => [...el.querySelectorAll("button")];

describe("VersionList", () => {
  it("lists versions newest first, with who saved each", () => {
    const { container } = renderDom(<VersionList versions={versions} selectedId="v2" drafting={false} onSelect={() => {}} />);
    expect(rows(container).map((b) => b.textContent!.slice(0, 9))).toEqual(["Version 2", "Version 1"]);
    expect(rows(container)[1].textContent).toContain("Ada Lovelace");
    expect(rows(container)[0].getAttribute("aria-current")).toBe("true");
  });

  it("puts the next version on top while drafting, and offers the draft action per version", () => {
    const { container } = renderDom(
      <VersionList versions={versions} selectedId="v2" drafting onSelect={() => {}} draftAction={(v) => <i>restore {v.id}</i>} />,
    );
    const current = container.querySelectorAll('[aria-current="true"]');
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toBe("Version 3Not saved yet");
    expect(container.querySelectorAll("i")).toHaveLength(2);
  });

  it("selects a version", async () => {
    const onSelect = vi.fn();
    const { container } = renderDom(<VersionList versions={versions} selectedId="v2" drafting={false} onSelect={onSelect} />);
    await act(async () => rows(container)[1].click());
    expect(onSelect).toHaveBeenCalledWith("v1");
  });

  it("numbers the first version 1", () => {
    expect(nextVersionNumber([])).toBe(1);
    expect(nextVersionNumber(versions)).toBe(3);
  });
});
