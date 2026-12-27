// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { RouterProvider, createMemoryRouter, useLoaderData } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/forms/components/FormBindingRow", () => ({ FormBindingRow: () => null }));

import { PartnerSettingsView } from "../../components/PartnerSettingsView";

const PATH = "/core/partners/settings";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]`)!;
const saveBar = () => document.querySelector("[data-save-bar]");
let view: ReturnType<typeof renderDom>;
let finishSave: (result: object) => void;

function type(name: string, value: string) {
  const el = field(name);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function mount() {
  const stored = { staleDays: 14, Hosting: 100000 };
  const router = createMemoryRouter(
    [
      {
        path: PATH,
        Component: () => <PartnerSettingsView data={useLoaderData()} />,
        loader: () => ({
          settings: {
            interviewPanelUserIds: [],
            staleDays: stored.staleDays,
            maintenancePrices: { Hosting: stored.Hosting, Mild: null, Medium: null },
          },
          coreMembers: [],
          selectableForms: [],
        }),
        action: async () => {
          const result = await new Promise<object>((resolve) => { finishSave = resolve; });
          if ("ok" in result) stored.Hosting = 200000;
          return result;
        },
      },
    ],
    { initialEntries: [PATH] },
  );
  view = renderDom(<RouterProvider router={router} />);
  await settle();
}

async function submit() {
  act(() => field("staleDays").form!.requestSubmit());
  await settle();
}

async function finish(result: object) {
  finishSave(result);
  await settle();
  await settle();
}

afterEach(() => view.unmount());

describe("the partner pipeline settings form", () => {
  it("shows what was stored after a save", async () => {
    await mount();
    type("staleDays", "");
    type("Hosting", "$2,000");
    await submit();
    await finish({ ok: true });
    expect(field("staleDays").value).toBe("14");
    expect(field("Hosting").value).toBe("2000");
    expect(saveBar()).toBeNull();
  });

  it("keeps what was typed while the save was running", async () => {
    await mount();
    type("Hosting", "$2,000");
    await submit();
    type("Mild", "50");
    await finish({ ok: true });
    expect(field("Mild").value).toBe("50");
    expect(saveBar()).not.toBeNull();
  });

  it("keeps the edits when the save is refused", async () => {
    await mount();
    type("Hosting", "lots");
    await submit();
    await finish({ error: "Hosting price is not a valid amount." });
    expect(field("Hosting").value).toBe("lots");
    expect(saveBar()!.textContent).toContain("Hosting price is not a valid amount.");
  });
});
