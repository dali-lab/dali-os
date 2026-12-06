// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom, click } from "~/test-utils/render";
import { MobileMailboxPicker, folderOptions } from "../MobileMailboxPicker";

const inboxes = [
  { id: "acc-1", label: "Team inbox" },
  { id: "acc-2", label: "Project inbox" },
];

function option(label: string) {
  return [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.includes(label)) as HTMLElement;
}

function setup(overrides: Partial<Parameters<typeof MobileMailboxPicker>[0]> = {}) {
  const onInbox = vi.fn();
  const onFolder = vi.fn();
  const view = renderDom(
    <MobileMailboxPicker
      inboxes={inboxes}
      inbox={null}
      folder="inbox"
      draftCount={0}
      onInbox={onInbox}
      onFolder={onFolder}
      {...overrides}
    />,
  );
  const trigger = (label: string) => view.container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
  return { ...view, onInbox, onFolder, trigger };
}

describe("folderOptions", () => {
  it("lists every folder with Drafts after Sent", () => {
    expect(folderOptions(0).map((o) => o.value)).toEqual(["inbox", "sent", "drafts", "all", "spam", "trash"]);
  });

  it("shows the draft count only when there are drafts", () => {
    expect(folderOptions(0).find((o) => o.value === "drafts")?.label).toBe("Drafts");
    expect(folderOptions(3).find((o) => o.value === "drafts")?.label).toBe("Drafts (3)");
  });
});

describe("MobileMailboxPicker", () => {
  it("only renders below md", () => {
    const { container, unmount } = setup();
    expect(container.firstElementChild?.className).toContain("md:hidden");
    unmount();
  });

  it("shows the current mailbox and folder", () => {
    const { trigger, unmount } = setup({ inbox: "acc-2", folder: "drafts", draftCount: 2 });
    expect(trigger("Mailbox").textContent).toBe("Project inbox");
    expect(trigger("Folder").textContent).toBe("Drafts (2)");
    unmount();
  });

  it("picks an inbox, and All inboxes clears it", async () => {
    const { trigger, onInbox, unmount } = setup({ inbox: "acc-1" });
    click(trigger("Mailbox"));
    await act(async () => {});
    click(option("Project inbox"));
    expect(onInbox).toHaveBeenLastCalledWith("acc-2");
    click(trigger("Mailbox"));
    await act(async () => {});
    click(option("All inboxes"));
    expect(onInbox).toHaveBeenLastCalledWith(null);
    unmount();
  });

  it("picks Drafts and other folders", async () => {
    const { trigger, onFolder, unmount } = setup();
    click(trigger("Folder"));
    await act(async () => {});
    click(option("Drafts"));
    expect(onFolder).toHaveBeenLastCalledWith("drafts");
    click(trigger("Folder"));
    await act(async () => {});
    click(option("Sent"));
    expect(onFolder).toHaveBeenLastCalledWith("sent");
    unmount();
  });
});
