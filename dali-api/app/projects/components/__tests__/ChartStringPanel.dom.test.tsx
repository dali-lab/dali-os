// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { ChartStringPanel } from "../ChartStringPanel";

vi.mock("~/projects/components/ChartStringLedger", () => ({
  GrantPicker: () => null,
  LedgerCard: () => null,
  LedgerRowStatus: () => null,
  PaysForSelect: () => null,
  useLabLines: () => [],
  useLedgerCheck: () => null,
}));

let answer: Record<string, unknown>;
beforeEach(() => {
  answer = { ok: true };
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
const form = () => document.querySelector<HTMLFormElement>("form");

async function mount() {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ChartStringPanel chartStrings={[]} termOptions={[{ id: "t1", code: "27W" }]} currentTermId="t1" />,
      action: () => ({ ...answer }),
    },
  ]);
  renderDom(<Stub initialEntries={["/"]} />);
  await settle();
}

async function save() {
  act(() => void form()!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await settle();
}

describe("ChartStringPanel", () => {
  it("opens the form again after a save, and closes it after the next", async () => {
    await mount();
    for (let i = 0; i < 2; i++) {
      click(button("Add a chart string"));
      expect(form()).not.toBeNull();
      await save();
      expect(form()).toBeNull();
    }
  });

  it("closes on a save with warnings and keeps them on show", async () => {
    answer = { ok: true, chartStringWarnings: ["That award ends soon."] };
    await mount();
    click(button("Add a chart string"));
    await save();
    expect(form()).toBeNull();
    expect(document.body.textContent).toContain("That award ends soon.");
  });

  it("stays open when the string is refused", async () => {
    answer = { error: "Chart string is required." };
    await mount();
    click(button("Add a chart string"));
    await save();
    expect(form()).not.toBeNull();
    expect(document.body.textContent).toContain("Chart string is required.");
  });

  it("names the field without the tip inside its label", async () => {
    await mount();
    click(button("Add a chart string"));
    const field = document.querySelector<HTMLInputElement>("input[name=chartString]")!;
    expect(field.labels).toHaveLength(1);
    expect(field.labels![0].textContent).toBe("Chart string");
    expect(field.labels![0].querySelector("button")).toBeNull();
  });
});
