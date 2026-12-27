// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { typeInto } from "~/test-utils/render";
import { SettingsTab } from "../SettingsTab";
import { button, courseData, find, mountCourse, press, text } from "./fixtures";

beforeEach(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

const titleInput = () => document.body.querySelector<HTMLInputElement>('input[name="title"]')!;
const show = (over = {}, offering = {}, options = {}) => mountCourse(<SettingsTab data={courseData(over, offering)} />, options);

describe("Course settings", () => {
  it("saves everything from one bar that only shows once something changed", async () => {
    const posts = await show();
    expect(button("Save changes")).toBeUndefined();
    typeInto(titleInput(), "Designing with numbers");
    await press(document.body);
    await press(button("Save changes"));
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ intent: "save-course-settings", title: "Designing with numbers", capacity: "20" });
  });

  it("puts the bar in the same column as the form, so it can stick over it", async () => {
    await show();
    typeInto(titleInput(), "Designing with numbers");
    await press(document.body);
    expect(document.body.querySelector("[data-save-bar]")!.parentElement!.contains(titleInput())).toBe(true);
  });

  it("puts the old values back on Discard", async () => {
    await show();
    typeInto(titleInput(), "Oops");
    await press(document.body);
    await press(button("Discard"));
    expect(titleInput().value).toBe("Designing with data");
    expect(button("Save changes")).toBeUndefined();
  });

  it("keeps what was typed and says why when the save fails", async () => {
    await show({}, {}, { reply: { error: "Title is required" } });
    typeInto(titleInput(), "Kept");
    await press(document.body);
    await press(button("Save changes"));
    expect(text()).toContain("Title is required");
    expect(titleInput().value).toBe("Kept");
  });

  it("shows the certificate template and decision emails to Core only", async () => {
    await show({ isCore: true });
    expect(button("Template")).toBeTruthy();
    expect(text()).toContain("Decision emails");
    expect(text()).toContain("Not written, so nothing sends");
    document.body.innerHTML = "";
    await show();
    expect(button("Template")).toBeUndefined();
    expect(text()).not.toContain("Decision emails");
  });

  it("has no certificate settings for a workshop", async () => {
    await show({ isCore: true }, { type: "Workshop" });
    expect(text()).not.toContain("Certificate templates");
    expect(button("Template")).toBeUndefined();
  });

  it("links the application form with how many questions it has", async () => {
    await show();
    expect(text()).toContain("4 questions");
    expect(find("a", "Open form")?.getAttribute("href")).toBe("/forms/edit/form1");
  });
});
