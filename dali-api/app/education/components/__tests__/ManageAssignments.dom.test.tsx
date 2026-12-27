// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: ({ children }: { children: unknown }) => children }));

import { typeInto } from "~/test-utils/render";
import { ManageAssignments, type ManageAssignment } from "../ManageCourseContent";
import { button, find, mountCourse, press, settle, text } from "../manage/__tests__/fixtures";

const assignment: ManageAssignment = {
  id: "w1",
  title: "Essay",
  dueAt: "2026-01-16T17:00:00Z",
  submissionType: "Doc",
  instructionsDocId: null,
  sessionId: null,
  sessionSequence: null,
  points: null,
  _count: { submissions: 1 },
  handedIn: 0,
};
const show = (options = {}) =>
  mountCourse(<ManageAssignments assignments={[assignment]} sessions={[]} studentCount={3} collabToken={null} userName="Ada" />, options);
const dialog = () => document.body.querySelector('[role="dialog"]');
const due = () => document.body.querySelector<HTMLInputElement>('input[name="dueAt"]')!;
const moveDueDate = async () => {
  await press(find("button", /^Due/));
  await press(Array.from(document.body.querySelectorAll("button")).filter((b) => b.textContent?.trim() === "20").at(-1));
};

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});

describe("ManageAssignments", () => {
  it("doesn't count opened work as handed in, and still won't delete over it", async () => {
    await show();
    expect(text()).toContain("0 of 3 handed in");
    await press(button("Actions for Essay"));
    const items = Array.from(document.body.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent);
    expect(items).toEqual(["Edit"]);
  });

  it("asks before closing over a new due date", async () => {
    await show();
    await press(button("Essay"));
    const before = due().value;
    await moveDueDate();
    expect(due().value).not.toBe(before);
    await press(button("Close"));
    expect(text()).toContain("Discard changes?");
  });

  it("closes without a question when nothing changed", async () => {
    await show();
    await press(button("Essay"));
    await press(button("Close"));
    expect(dialog()).toBeNull();
  });

  it("stays open with the edit and the reason when the save is refused", async () => {
    await show({ reply: { error: "Title is required" } });
    await press(button("Essay"));
    typeInto(document.body.querySelector<HTMLInputElement>('input[name="title"]')!, "Long essay");
    await press(button("Save"));
    expect(dialog()?.textContent).toContain("Title is required");
    expect(document.body.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe("Long essay");
  });

  it("closes once the save goes through", async () => {
    const posts = await show();
    await press(button("Essay"));
    await press(button("Save"));
    await settle();
    expect(posts[0]).toMatchObject({ intent: "update-assignment", assignmentId: "w1", title: "Essay" });
    expect(dialog()).toBeNull();
  });
});
