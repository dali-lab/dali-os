// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoutesStub, redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
import { DescriptionSegment, RecordingPolicySegment, StatusSegment, VisibilitySegment } from "../DetailsSegments";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

async function mount(segment: ReactNode, action: () => unknown) {
  const Stub = createRoutesStub([{ path: "/", Component: () => <>{segment}</>, action }]);
  renderDom(
    <DialogProvider>
      <Stub initialEntries={["/"]} />
    </DialogProvider>,
  );
  await settle();
  click(button("Edit")!);
}

describe("saving a project section", () => {
  it("keeps what was typed when the save is refused", async () => {
    await mount(<DescriptionSegment description="Old" canEdit />, () => ({ error: "Too long." }));
    const box = () => document.querySelector<HTMLTextAreaElement>("textarea[name=description]")!;
    typeInto(box(), "New words");
    click(button("Save")!);
    await settle();
    expect(box().value).toBe("New words");
  });

  it.each([
    ["description", <DescriptionSegment key="d" description="Old" canEdit />],
    ["status", <StatusSegment key="s" status="Active" canEdit />],
    ["visibility", <VisibilitySegment key="v" isPrivate={false} canEdit />],
    ["recording", <RecordingPolicySegment key="r" recordingPolicy="Allowed" canEdit />],
  ])("stays open while the %s saves, then closes", async (_name, segment) => {
    let answer!: (v: unknown) => void;
    await mount(segment, () => new Promise((resolve) => (answer = resolve)));
    click(button("Save")!);
    await settle();
    expect(button("Cancel")).toBeDefined();
    answer(redirect("/"));
    await settle();
    expect(button("Cancel")).toBeUndefined();
    expect(button("Edit")).toBeDefined();
  });
});
