// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/core/lib/core-channel.server", () => ({ getCoreChannelId: vi.fn(), saveCoreChannel: vi.fn() }));

const receivers = vi.hoisted(() => vi.fn());
vi.mock("~/components/drive/DriveReceivers", () => ({
  DriveReceivers: (props: object) => {
    receivers(props);
    return null;
  },
}));

import { ToastProvider } from "~/components/ui/toast";
import CoreSettingsPage from "../core.settings";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

async function saveWith(result: { ok: boolean; error?: string }) {
  const saved: string[] = [];
  let channelId = "C0123ABCD";
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: CoreSettingsPage as never,
      HydrateFallback: () => null,
      loader: () => ({ channelId }),
      action: async ({ request }) => {
        const channel = String((await request.formData()).get("channel"));
        saved.push(channel);
        if (result.ok) channelId = channel.split("/").at(-1)!;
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

describe("Core's Slack channel", () => {
  it("starts from the saved channel, and shows the save bar only while it differs", async () => {
    const { saved, container } = await saveWith({ ok: true });
    expect(saved).toEqual(["https://dali-lab.slack.com/archives/C04CORE26S"]);
    expect(document.body.textContent).toContain("Saved");
    expect(container.querySelector("[data-save-bar]")).toBeNull();
  });

  it("shows the stored ID after a link is saved, and still notices the next edit", async () => {
    const { saved, container, field } = await saveWith({ ok: true });
    expect(field().value).toBe("C04CORE26S");
    expect(container.querySelector("[data-save-bar]")).toBeNull();

    typeInto(field(), "C0999ZZZZ");
    await settle();
    expect(container.querySelector("[data-save-bar]")).not.toBeNull();
    act(() => getButton(container, "Save changes").click());
    await settle();
    expect(saved.at(-1)).toBe("C0999ZZZZ");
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

describe("the rest of Core settings", () => {
  it("offers Core's folders and links to the setup that has its own page", async () => {
    const { container } = await saveWith({ ok: true });
    expect(receivers).toHaveBeenLastCalledWith(expect.objectContaining({ processType: "Core", processId: "core" }));
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/core/access",
      "/core/communications/email",
    ]);
  });
});
