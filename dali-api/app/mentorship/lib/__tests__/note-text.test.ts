import { beforeEach, expect, it, vi } from "vitest";
import { cachedNoteText, forgetNoteText, loadNoteText } from "../note-text";

const body = (text: string) => ({ ok: true, json: async () => ({ contentJson: [{ type: "paragraph", content: [{ type: "text", text }] }] }) });
const get = vi.fn();

beforeEach(() => {
  forgetNoteText("n1");
  get.mockReset();
  vi.stubGlobal("fetch", get);
});

it("loads a note once, however many cells ask", async () => {
  get.mockResolvedValue(body("First draft"));
  expect(await Promise.all([loadNoteText("n1"), loadNoteText("n1")])).toEqual(["First draft", "First draft"]);
  await loadNoteText("n1");
  expect(get).toHaveBeenCalledTimes(1);
  expect(cachedNoteText("n1")).toBe("First draft");
});

it("reads the note again after it is forgotten", async () => {
  get.mockResolvedValueOnce(body("First draft")).mockResolvedValueOnce(body("Edited"));
  await loadNoteText("n1");
  forgetNoteText("n1");
  expect(cachedNoteText("n1")).toBeNull();
  expect(await loadNoteText("n1")).toBe("Edited");
});

it("doesn't keep text that was already loading when the note was forgotten", async () => {
  let finish!: (v: unknown) => void;
  get.mockReturnValueOnce(new Promise((r) => (finish = r)));
  const old = loadNoteText("n1");
  forgetNoteText("n1");
  finish(body("Old"));
  await old;
  expect(cachedNoteText("n1")).toBeNull();
});

it("tries again after a failed load", async () => {
  get.mockResolvedValueOnce({ ok: false, status: 500 }).mockResolvedValueOnce(body("Back"));
  await expect(loadNoteText("n1")).rejects.toThrow("500");
  expect(await loadNoteText("n1")).toBe("Back");
});
