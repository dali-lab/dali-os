// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-home.server", () => ({ loadPartnerDocuments: vi.fn() }));

import PartnerDocuments from "../partner.documents";

const invoice = { id: "i1", reference: "INV-1", projectName: null, amountCents: 5000, status: "Issued", issuedAt: null, dueAt: null, paidAt: null };

async function row(over: object) {
  const Stub = createRoutesStub([
    { path: "/", Component: PartnerDocuments as never, loader: () => ({ invoices: [{ ...invoice, ...over }], agreements: [], dueCents: 0 }), HydrateFallback: () => null },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  return container.querySelector("li")!.textContent;
}

it("shows the issued and due days Core picked", async () => {
  const text = await row({ issuedAt: "2027-01-01T00:00:00.000Z", dueAt: "2027-01-15T00:00:00.000Z" });
  expect(text).toMatch(/Issued Jan 1(?!\d)/);
  expect(text).toContain("Due Jan 15");
});

it("shows the Eastern day an invoice was issued or paid", async () => {
  const text = await row({ status: "Paid", issuedAt: "2027-01-02T01:30:00.000Z", paidAt: "2027-01-15T01:30:00.000Z" });
  expect(text).toMatch(/Issued Jan 1(?!\d)/);
  expect(text).toContain("Paid Jan 14");
});
