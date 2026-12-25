// @vitest-environment jsdom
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
