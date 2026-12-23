// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import { NewMemberChannelRow } from "../NewMemberChannelRow";

const submitted = vi.fn();
let reply: Record<string, unknown>;

async function mount() {
  const Stub = createRoutesStub([
    {
      path: "/hiring/onboarding",
      Component: () => (
        <NewMemberChannelRow
          terms={[{ id: "t-27s", code: "27S" }, { id: "t-27w", code: "27W" }]}
          defaultTermId="t-27w"
        />
      ),
      action: async ({ request }) => {
        submitted(Object.fromEntries(await request.formData()));
        return reply;
      },
    },
  ]);
  const { container } = renderDom(
    createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/hiring/onboarding"] })),
  );
  await act(async () => {});
  return container;
}

async function click(label: string) {
  const buttons = [...document.querySelectorAll("button")].filter((b) => b.textContent === label);
  await act(async () => {
    buttons.at(-1)!.click();
    await new Promise((r) => setTimeout(r, 20));
  });
}

beforeEach(() => {
  submitted.mockReset();
  reply = { ok: true, message: "Created #new-membs-27w and added 3 people." };
});

describe("NewMemberChannelRow", () => {
  it("names the default term's channel, asks first, then submits and shows the result", async () => {
    const container = await mount();
    expect(container.textContent).toContain("Creates #new-membs-27w");

    await click("Create + invite");
    expect(document.body.textContent).toContain("Set up #new-membs-27w?");
    expect(submitted).not.toHaveBeenCalled();

    await click("Create + invite");
    expect(submitted).toHaveBeenCalledExactlyOnceWith({ intent: "new-member-channel", termId: "t-27w" });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(reply.message);
  });

  it("does nothing when the confirmation is cancelled", async () => {
    await mount();
    await click("Create + invite");
    await click("Cancel");
    expect(submitted).not.toHaveBeenCalled();
  });

  it("shows an error", async () => {
    reply = { error: "No new members start in 27W yet." };
    const container = await mount();
    await click("Create + invite");
    await click("Create + invite");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(reply.error);
  });
});
