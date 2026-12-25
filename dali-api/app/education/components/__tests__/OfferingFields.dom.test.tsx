// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/education/components/OfferingCover", () => ({ OfferingCoverField: () => null }));

import { CertificateFields, DetailsFields, OfferingFields } from "../OfferingFields";

const mount = (ui: React.ReactNode) => renderDom(<MemoryRouter><form>{ui}</form></MemoryRouter>).container;
const values = (el: HTMLElement) => Object.fromEntries(new FormData(el.querySelector("form")!));

it("starts a workshop with no review and no certificate rule", () => {
  const el = mount(<OfferingFields />);
  expect(values(el)).toMatchObject({ type: "Workshop", capacity: "20" });
  expect(values(el)).not.toHaveProperty("requiresReview");
  expect(values(el)).not.toHaveProperty("completionAmount");
});

it("turns review and the certificate rule on for a miniseries", async () => {
  const el = mount(<OfferingFields />);
  await act(async () => el.querySelector<HTMLElement>('button[aria-label="Type"], [role="combobox"][aria-label="Type"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent!.startsWith("Miniseries"))!.click());
  expect(values(el)).toMatchObject({ type: "Miniseries", requiresReview: "true", completionAmount: "80", completionMode: "percent" });
});

it("keeps the type of a saved course fixed", () => {
  const el = mount(<DetailsFields values={{ type: "Miniseries", title: "Intro" }} typeLocked />);
  expect(el.textContent).toContain("This can't change once a course is made.");
  expect(el.querySelector<HTMLButtonElement>('button[aria-label="Type"]')!.disabled).toBe(true);
});

it("counts sessions instead of a percent when the course is set that way", () => {
  expect(values(mount(<CertificateFields values={{ completionMinSessions: 5 }} />))).toMatchObject({ completionAmount: "5", completionMode: "sessions" });
});
