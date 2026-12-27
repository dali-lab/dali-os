// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { renderDom } from "~/test-utils/render";
import { SetupSaveBar, useSetupPart } from "../SetupSaveBar";

let started: string[] = [];
let finish: Record<string, (error?: string) => void> = {};

function Card({ name, invalid = null }: { name: string; invalid?: string | null }) {
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  finish[name] = (refused) => {
    setSaving(false);
    setError(refused ?? null);
    if (!refused) setDirty(false);
  };
  useSetupPart(name, {
    label: name,
    dirty,
    saving,
    invalid: dirty ? invalid : null,
    error,
    save: () => {
      started.push(name);
      setSaving(true);
    },
    discard: () => setDirty(false),
  });
  return (
    <button type="button" onClick={() => setDirty(true)}>
      Edit {name}
    </button>
  );
}

function open(cards = [<Card key="a" name="Dates" />, <Card key="b" name="Timeline" />]) {
  started = [];
  finish = {};
  const router = createMemoryRouter([{ path: "/", element: <SetupSaveBar>{cards}</SetupSaveBar> }]);
  const { container } = renderDom(<RouterProvider router={router} />);
  const press = (label: string) =>
    act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!.click());
  const bars = () => container.querySelectorAll("[data-save-bar]");
  return { container, press, bars };
}
const done = (name: string, error?: string) => act(async () => finish[name](error));

describe("the Setup tab's save bar", () => {
  it("is one bar however many cards changed, and none before that", async () => {
    const { press, bars } = open();
    expect(bars()).toHaveLength(0);
    await press("Edit Dates");
    await press("Edit Timeline");
    expect(bars()).toHaveLength(1);
  });

  it("saves every changed card, one after another", async () => {
    const { press, bars } = open();
    await press("Edit Dates");
    await press("Edit Timeline");
    await press("Save changes");
    expect(started).toEqual(["Dates"]);
    await done("Dates");
    expect(started).toEqual(["Dates", "Timeline"]);
    await done("Timeline");
    expect(bars()).toHaveLength(0);
  });

  it("saves only the card that changed", async () => {
    const { press } = open();
    await press("Edit Timeline");
    await press("Save changes");
    await done("Timeline");
    expect(started).toEqual(["Timeline"]);
  });

  it("stops at a refused save, says which card, and can save again", async () => {
    const { press, bars } = open();
    await press("Edit Dates");
    await press("Edit Timeline");
    await press("Save changes");
    await done("Dates", "Pick a later date.");
    expect(started).toEqual(["Dates"]);
    expect(bars()[0].textContent).toContain("Dates: Pick a later date.");
    await press("Save changes");
    expect(started).toEqual(["Dates", "Dates"]);
  });

  it("won't save while a card is invalid, and discards every card", async () => {
    const { container, press, bars } = open([<Card key="a" name="Dates" />, <Card key="b" name="Timeline" invalid="Weeks overlap" />]);
    await press("Edit Dates");
    await press("Edit Timeline");
    expect(container.textContent).toContain("Timeline: Weeks overlap");
    await press("Save changes");
    expect(started).toEqual([]);
    await press("Discard");
    expect(bars()).toHaveLength(0);
  });
});
