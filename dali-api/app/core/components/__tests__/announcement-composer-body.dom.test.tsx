// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { mountPage, mockFetch } from "~/booking/components/__tests__/harness";

vi.mock("~/components/doc", () => ({
  DocEditor: ({ onChange }: { onChange: (blocks: unknown) => void }) => (
    <button type="button" data-testid="type-body" onClick={() => onChange([{ id: "b1", type: "paragraph" }])}>
      type body
    </button>
  ),
}));

const { Composer } = await import("../AnnouncementsPage");

const data = { members: [{ id: "u1", name: "Grace Hopper", email: null, photoUrl: null }], groups: [], publishedForms: [], pending: [], sent: [], sentNextCursor: null, matching: 0, total: 0 };

function Host() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="reopen" onClick={() => setOpen(true)}>
        reopen
      </button>
      <Composer open={open} onClose={() => setOpen(false)} onDone={() => setOpen(false)} data={data} seedFormId="" seedAllMembers />
    </>
  );
}

const byText = (text: string) => [...document.body.querySelectorAll<HTMLElement>("button")].filter((b) => b.textContent?.trim() === text);
const click = (el: HTMLElement) => act(async () => el.click());
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const titleField = () => document.body.querySelector<HTMLInputElement>("input[placeholder='What do people need to do?']")!;
const setTitle = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(titleField(), value);
    titleField().dispatchEvent(new Event("input", { bubbles: true }));
  });

async function sendWithTitle() {
  await setTitle("Hello");
  await click(byText("Send now")[0]);
  await flush();
  await click(byText("Send").at(-1)!);
  await flush();
}

afterEach(() => vi.unstubAllGlobals());

describe("announcement composer body", () => {
  it("sends the body the editor holds while it stays open", async () => {
    const http = mockFetch();
    http.reply(200, { count: 1 });
    await mountPage(<Host />);
    await click(document.body.querySelector<HTMLElement>("[data-testid='type-body']")!);
    await sendWithTitle();
    expect(http.last().body.bodyBlocks).toEqual([{ id: "b1", type: "paragraph" }]);
  });

  it("does not send a body typed before the composer was closed and reopened", async () => {
    const http = mockFetch();
    http.reply(200, { count: 1 });
    await mountPage(<Host />);
    await click(document.body.querySelector<HTMLElement>("[data-testid='type-body']")!);
    await setTitle("Draft");
    await click(byText("Cancel")[0]);
    await click(byText("Discard")[0]);
    await flush();
    await click(document.body.querySelector<HTMLElement>("[data-testid='reopen']")!);
    await click(byText("Whole lab · 1")[0]);
    await sendWithTitle();
    expect(http.last().body).not.toHaveProperty("bodyBlocks");
  });

  it("asks before Cancel drops a draft, and empties it only when discarded", async () => {
    await mountPage(<Host />);
    await setTitle("Draft");
    await click(byText("Cancel")[0]);
    await click(byText("Keep editing")[0]);
    await flush();
    expect(titleField().value).toBe("Draft");
    await click(byText("Cancel")[0]);
    await click(byText("Discard")[0]);
    await flush();
    expect(titleField()).toBeNull();
    await click(document.body.querySelector<HTMLElement>("[data-testid='reopen']")!);
    expect(titleField().value).toBe("");
    expect(byText("Whole lab · 1")[0]!.getAttribute("aria-pressed")).toBe("false");
  });

  it("asks before Cancel drops the people picked", async () => {
    await mountPage(<Host />);
    await click(byText("Whole lab · 1")[0]);
    await click(document.body.querySelector<HTMLElement>("[aria-label='Add a person']")!);
    await click([...document.body.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent!.includes("Grace"))!);
    await click(byText("Cancel")[0]);
    expect(byText("Keep editing")).toHaveLength(1);
  });

  it("closes without asking when nothing was entered", async () => {
    await mountPage(<Host />);
    await click(byText("Cancel")[0]);
    expect(titleField()).toBeNull();
  });
});
