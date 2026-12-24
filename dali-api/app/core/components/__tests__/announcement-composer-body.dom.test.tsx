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

const data = { members: [], groups: [], publishedForms: [], pending: [], sent: [], sentNextCursor: null, matching: 0, total: 0 };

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

async function sendWithTitle() {
  const input = document.body.querySelector<HTMLInputElement>("input[placeholder='What do people need to do?']")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, "Hello");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(byText("Send now")[0]);
  await flush();
  await click(byText("Send now").at(-1)!);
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
    await click(byText("Cancel")[0]);
    await click(document.body.querySelector<HTMLElement>("[data-testid='reopen']")!);
    await sendWithTitle();
    expect(http.last().body).not.toHaveProperty("bodyBlocks");
  });
});
