// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/MentionTextInput", () => ({ MentionTextInput: () => null }));
vi.mock("~/email/components/Composer", () => ({ Composer: () => null }));
vi.mock("~/email/components/MailBody", () => ({ MailBody: () => null }));
vi.mock("~/email/components/ApplicantLinkSection", () => ({ ApplicantLinkSection: () => null }));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: async () => true }) }));

import { ThreadView } from "~/email/components/ThreadView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const author = { id: "u1", name: "Ada Lovelace", photoUrl: null };

async function mount() {
  const thread = {
    error: false,
    accountId: "a1",
    threadId: "t1",
    subject: "Kickoff",
    messages: [],
    comments: [
      { id: "c1", body: "Mine", createdAt: new Date(0).toISOString(), author, mine: true },
      { id: "c2", body: "Theirs", createdAt: new Date(0).toISOString(), author, mine: false },
    ],
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(ThreadView, {
          thread: thread as never,
          accounts: [],
          drafts: [],
          aiEnabled: false,
          directory: {} as never,
          expandButton: null,
          onClose: () => {},
          onThreadAction: () => {},
        }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ThreadView private comments", () => {
  it("shows delete only on your own comment, revealed on hover and always on touch", async () => {
    await mount();
    const buttons = container.querySelectorAll("button[aria-label='Delete comment']");
    expect(buttons).toHaveLength(1);
    const classes = buttons[0].className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["opacity-0", "group-hover:opacity-100", "touch:opacity-100"]));
  });
});
