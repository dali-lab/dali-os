import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("~/components/ui/empty-state/art", () => ({ EMPTY_STATE_ART: { "signed-page": () => null } }));

import { AfterSubmit } from "../AfterSubmit";
import type { DomainAppData } from "~/hiring/components/ApplicationTracker";

const app = (domainName: string, inferredStatus: DomainAppData["inferredStatus"], open = true): DomainAppData => ({
  id: domainName,
  domainId: domainName,
  domainName,
  inferredStatus,
  open,
  interview: null,
});

const changeable = (apps: DomainAppData[]) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <AfterSubmit firstName="Ada" confirmationTo={null} cycleId="c1" domainApplications={apps} interviewMinutes={null} />
    </MemoryRouter>,
  ).split("You can still change it")[1] ?? "";

it("offers changes to open domains that are sent or unsent, not to a withdrawn or closed one", () => {
  const html = changeable([
    app("Design", "Pending"),
    app("Product", "ApplicationOpen"),
    app("Engineering", "Withdrawn" as DomainAppData["inferredStatus"]),
    app("Staff", "Pending", false),
  ]);
  expect(html).toContain("Design");
  expect(html).toContain("Product");
  expect(html).not.toContain("Engineering");
  expect(html).not.toContain("Staff");
});
