// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, renderDom, typeInto } from "~/test-utils/render";
import { NewProjectDialog } from "../NewProjectDialog";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
const name = () => document.querySelector<HTMLInputElement>("input[name=name]")!;

async function mount(action: () => unknown = () => null) {
  const onClose = vi.fn();
  const Stub = createRoutesStub([
    {
      path: "/projects",
      action,
      Component: () => (
        <NewProjectDialog terms={[]} partnerOrgs={[]} templates={[]} presetTemplateId="" provisionTargets={null} onClose={onClose} />
      ),
    },
  ]);
  renderDom(
    <DialogProvider>
      <Stub initialEntries={["/projects"]} />
    </DialogProvider>,
  );
  await settle();
  return onClose;
}

describe("New project", () => {
  it("can't be closed while the project is being created", async () => {
    let answer!: (v: unknown) => void;
    const onClose = await mount(() => new Promise((resolve) => (answer = resolve)));
    expect(document.querySelector("[aria-label=Close]")).not.toBeNull();
    typeInto(name(), "Compass");
    act(() => name().form!.requestSubmit());
    await settle();
    expect(button("Cancel").disabled).toBe(true);
    expect(document.querySelector("[aria-label=Close]")).toBeNull();
    act(() => void name().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    expect(document.body.textContent).not.toContain("Discard changes?");
    expect(onClose).not.toHaveBeenCalled();

    answer({ error: "That term no longer exists." });
    await settle();
    expect(document.body.textContent).toContain("That term no longer exists.");
    expect(button("Cancel").disabled).toBe(false);
  });

  it("labels the name box, not the icon picker beside it", async () => {
    await mount();
    expect(name().labels).toHaveLength(1);
    const label = name().labels![0];
    expect(label.textContent).toBe("Name");
    expect(label.querySelector("button")).toBeNull();
    expect(label.control).toBe(name());
  });
});
