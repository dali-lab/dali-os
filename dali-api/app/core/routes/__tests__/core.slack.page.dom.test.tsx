// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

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
  const field = () => container.querySelector<HTMLInputElement>('input[name="channel"]')!;
  expect(field().value).toBe("C0123ABCD");
  expect(container.querySelector("[data-save-bar]")).toBeNull();
  typeInto(field(), "https://dali-lab.slack.com/archives/C04CORE26S");
  await settle();
  act(() => getButton(container, "Save changes").click());
  await settle();
  return { saved, container, field };
}

describe("Core's Slack page", () => {
  it("starts from the saved channel, and shows the save bar only while it differs", async () => {
    const { saved, container } = await saveWith({ ok: true });
    expect(saved).toEqual(["https://dali-lab.slack.com/archives/C04CORE26S"]);
    expect(document.body.textContent).toContain("Saved");
    expect(container.querySelector("[data-save-bar]")).toBeNull();
  });

  it("says why a channel was refused", async () => {
    const { container, field } = await saveWith({ ok: false, error: "That channel is public." });
    expect(container.querySelector("[data-save-bar] [role=status]")?.textContent).toBe("That channel is public.");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    act(() => getButton(container, "Discard").click());
    await settle();
    expect(field().value).toBe("C0123ABCD");
    expect(container.querySelector("[data-save-bar]")).toBeNull();
  });
});
