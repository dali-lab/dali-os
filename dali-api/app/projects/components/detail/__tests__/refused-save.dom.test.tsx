// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoutesStub, redirect } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
import { RecordingPolicySegment, StatusSegment, VisibilitySegment } from "../DetailsSegments";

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
  it.each([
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
