// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/core/lib/core-channel.server", () => ({ getCoreChannelId: vi.fn(), saveCoreChannel: vi.fn() }));

import { ToastProvider } from "~/components/ui/toast";
import CoreSlackPage from "../core.slack";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

async function saveWith(result: { ok: boolean; error?: string }) {
  const saved: string[] = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: CoreSlackPage as never,
      HydrateFallback: () => null,
      loader: () => ({ channelId: "C0123ABCD" }),
      action: async ({ request }) => {
        saved.push(String((await request.formData()).get("channel")));
        return result;
      },
    },
  ]);
  const { container } = renderDom(
    <ToastProvider>
      <Stub initialEntries={["/"]} />
    </ToastProvider>,
  );
  await settle();
  act(() => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  await settle();
  return { saved, container };
}

describe("Core's Slack page", () => {
  it("starts from the saved channel and confirms a save", async () => {
    const { saved, container } = await saveWith({ ok: true });
    expect(saved).toEqual(["C0123ABCD"]);
    expect(document.body.textContent).toContain("Saved");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("says why a channel was refused", async () => {
    const { container } = await saveWith({ ok: false, error: "That channel is public." });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("That channel is public.");
  });
});
