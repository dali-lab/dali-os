// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { click, renderDom } from "~/test-utils/render";

const submit = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (orig) => ({ ...(await orig<object>()), useSubmit: () => submit }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { AgreementSettings, type AgreementSettingsProps } from "./AgreementSettings";

const agreement = {
  slug: "mentor",
  kind: "General",
  gateScope: "None",
  audience: "Manual",
  cadence: "Once",
  requiresMenteeCountersign: false,
};
const mount = (over: Partial<AgreementSettingsProps["agreement"]> = {}, inForceCount = 0) =>
  renderDom(<AgreementSettings agreement={{ ...agreement, ...over }} inForceCount={inForceCount} />).container;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function pick(c: HTMLElement, label: string, option: string) {
  click(c.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!);
  await settle();
  click([...document.querySelectorAll<HTMLElement>("[role='option']")].find((o) => o.textContent?.startsWith(option))!);
  await settle();
}

beforeEach(() => {
  submit.mockReset();
  confirm.mockReset();
});

describe("agreement settings", () => {
  it.each([
    ["Enforcement", "Hard-gate", { gateScope: "App" }],
    ["Audience", "New members", { audience: "NewMembers" }],
    ["Cadence", "Per term", { cadence: "PerTerm" }],
    ["Type", "Partner contract", { kind: "PartnerContract" }],
  ])("saves %s when it changes", async (label, option, fields) => {
    await pick(mount(), label, option);
    expect(submit).toHaveBeenCalledWith({ intent: "update", ...fields }, { method: "post" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("saves nothing when the same value is picked", async () => {
    await pick(mount({}, 1), "Audience", "Manual");
    expect(confirm).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("asks first while it is in force (%s)", async (answer, calls) => {
    confirm.mockResolvedValue(answer);
    await pick(mount({}, 2), "Audience", "New members");
    expect(confirm.mock.calls[0][0].description).toContain("in force in 2 places");
    expect(submit).toHaveBeenCalledTimes(calls);
  });

  it("offers mentee countersign only for mentors, and asks before turning it on while in force", async () => {
    expect(mount().textContent).not.toContain("Mentee countersign");
    confirm.mockResolvedValue(true);
    const c = mount({ audience: "Mentors" }, 1);
    click(c.querySelector<HTMLElement>("input[type='checkbox'], [role='switch']")!);
    await settle();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Require mentee countersignatures?" }));
    expect(submit).toHaveBeenCalledWith({ intent: "update", requiresMenteeCountersign: "true" }, { method: "post" });
  });
});
