// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import { createRoutesStub } from "react-router";
import type { ComponentProps } from "react";
import { renderDom } from "~/test-utils/render";
import { ComplianceBlock } from "~/members/components/ComplianceBlock";

type Compliance = NonNullable<ComponentProps<typeof ComplianceBlock>["compliance"]>;

const show = (compliant: boolean) => {
  const compliance = {
    ce: { compliant, credits: compliant ? 1 : 0, reflected: false, termCode: "26F" },
    agreements: [],
    staffingForms: [],
  } as unknown as Compliance;
  const Stub = createRoutesStub([{ path: "/", Component: () => <ComplianceBlock compliance={compliance} isSelf /> }]);
  return renderDom(<Stub initialEntries={["/"]} />).container;
};

describe("the CE credit line on a profile", () => {
  it("is a success notice once the credit is met", () => {
    expect(show(true).querySelector("[data-notice=success]")!.textContent).toContain("CE credit met for 26F");
  });

  it("is a warning notice with a way to earn it while it is not", () => {
    const notice = show(false).querySelector("[data-notice=warning]")!;
    expect(notice.textContent).toContain("CE credit outstanding for 26F");
    expect(notice.querySelector("a")!.getAttribute("href")).toBe("/education");
  });
});

it("dates agreements and forms by the reader's own day", async () => {
  const compliance = {
    ce: null,
    agreements: [{ signatureId: "s1", bindingId: "b1", documentName: "Term agreement", context: "26F", signedAt: "2026-10-12T03:00:00.000Z" }],
    staffingForms: [{ slot: "x", slotLabel: "Staffing form", submitted: true, submittedAt: "2026-10-14T03:00:00.000Z", fillLink: "/f" }],
  } as unknown as Compliance;
  const Stub = createRoutesStub([
    { id: "routes/layout", path: "/", loader: () => ({ userTimeZone: "Asia/Seoul" }), Component: () => <ComplianceBlock compliance={compliance} isSelf /> },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  expect(container.textContent).toContain("Oct 12");
  expect(container.textContent).toContain("Submitted Oct 14");
});
