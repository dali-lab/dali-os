// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: async () => true, prompt: async () => null }) }));
vi.mock("~/email/components/MailBody", () => ({ MailBody: () => null }));
vi.mock("~/email/components/ApplicantLinkSection", () => ({ ApplicantLinkSection: () => null }));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));

import { ThreadView } from "~/email/components/ThreadView";

const tick = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
type Row = { id: string; body: string };
let drafts: Row[];
let comments: string[];
let refuse: Response | null;
let router: ReturnType<typeof createMemoryRouter>;

function Page() {
  const data = useLoaderData() as { drafts: object[] };
  return (
    <ThreadView
      thread={
        {
          error: false, accountId: "a1", threadId: "t1", comments: [], applicantLinksEnabled: false, applicantLink: null,
          messages: [{ id: "m1", from: "Grace <grace@x.edu>", to: "lab@x.edu", cc: "", subject: "Hi", date: "2026-12-26T01:30:00.000Z", html: null, text: "Hi", attachments: [] }],
        } as never
      }
      accounts={[{ id: "a1", address: "lab@x.edu", label: "Lab", connected: true }] as never}
      drafts={data.drafts as never}
      aiEnabled={false}
      directory={{ people: [], domains: [] }}
      expandButton={null}
      acting={false}
      onThreadAction={() => {}}
    />
  );
}

async function mount() {
  router = createMemoryRouter([
    {
      path: "/",
      Component: Page,
      loader: () => ({
        drafts: drafts.map((d) => ({ ...d, accountId: "a1", threadId: "t1", to: "grace@x.edu", cc: "", bcc: "", subject: "", shared: false, mine: true, author: "Me", attachments: [] })),
      }),
      action: async ({ request }) => {
        const form = await request.formData();
        const intent = form.get("intent");
        if (refuse) return refuse;
        if (intent === "saveDraft") {
          drafts = [{ id: "d1", body: String(form.get("body")) }];
          return { ok: true, draftId: "d1" };
        }
        if (intent === "send") {
          drafts = [];
          return { ok: true, sent: true };
        }
        comments.push(String(form.get("body")));
        return { ok: true };
      },
    },
  ]);
  renderDom(<RouterProvider router={router} />);
  await tick();
}

const message = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Message']");
const press = (name: string) => click(getButton(document, name));

beforeEach(() => {
  drafts = [];
  comments = [];
  refuse = null;
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("a reply", () => {
  it("says Draft saved and keeps the text, with what was typed meanwhile, then says Sent and closes", async () => {
    await mount();
    press("Reply");
    typeInto(message()!, "Hello");
    press("Save draft");
    typeInto(message()!, "Hello and more");
    await tick();
    expect(toast.success.mock.calls).toEqual([["Draft saved"]]);
    expect(message()!.value).toBe("Hello and more");
    press("Send");
    await tick();
    expect(toast.success).toHaveBeenLastCalledWith("Sent");
    expect(message()).toBeNull();
    expect(getButton(document, "Reply")).toBeTruthy();
  });

  it("says Sent for a draft saved earlier", async () => {
    drafts = [{ id: "d9", body: "Saved earlier" }];
    await mount();
    expect(message()!.value).toBe("Saved earlier");
    press("Send");
    await tick();
    expect(toast.success.mock.calls).toEqual([["Sent"]]);
    expect(message()).toBeNull();
  });

  it("opens a draft a teammate shares, and closes it once they send it unless you've typed more", async () => {
    await mount();
    expect(message()).toBeNull();
    drafts = [{ id: "d2", body: "Theirs" }];
    await act(() => router.revalidate());
    await tick();
    expect(message()!.value).toBe("Theirs");
    drafts = [];
    await act(() => router.revalidate());
    await tick();
    expect(message()).toBeNull();

    drafts = [{ id: "d3", body: "Again" }];
    await act(() => router.revalidate());
    await tick();
    typeInto(message()!, "Again, with mine");
    drafts = [];
    await act(() => router.revalidate());
    await tick();
    expect(message()!.value).toBe("Again, with mine");
  });
});

describe("a private comment", () => {
  const box = () => document.querySelector<HTMLInputElement>("section[aria-label='Private comments'] input")!;

  it("keeps the text and says why when it is refused, and clears once it is posted", async () => {
    refuse = Response.json({ error: "Inbox not found." }, { status: 404 });
    await mount();
    typeInto(box(), "fyi");
    press("Comment");
    await tick();
    expect(toast.error).toHaveBeenCalledWith("Inbox not found.");
    expect(box().value).toBe("fyi");
    refuse = null;
    press("Comment");
    await tick();
    expect(comments).toEqual(["fyi"]);
    expect(box().value).toBe("");
  });

  it("isn't posted by the Enter that accepts a Japanese word", async () => {
    await mount();
    typeInto(box(), "かな");
    const enter = (isComposing: boolean) =>
      act(() => void box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing })));
    enter(true);
    await tick();
    expect(comments).toEqual([]);
    enter(false);
    await tick();
    expect(comments).toEqual(["かな"]);
  });
});
