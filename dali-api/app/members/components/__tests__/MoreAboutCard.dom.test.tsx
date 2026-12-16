// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { MoreAboutCard } from "~/members/components/MemberProfileView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dietary = "Vegetarian, no tree nuts or sesame (severe allergy, carries an EpiPen)";
const member = {
  firstName: "Aleksandra",
  lastName: "Wolfeschlegelsteinhausenbergerdorff",
  netId: "f00w7z9",
  hometown: "Thành phố Hồ Chí Minh, Việt Nam",
  birthday: null,
  dietaryRestrictions: dietary,
} as never;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MoreAboutCard", () => {
  it("wraps a long value between words instead of splitting them", async () => {
    const Stub = createRoutesStub([{ path: "/", Component: () => createElement(MoreAboutCard, { member, canEdit: false }) }]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    const values = [...container.querySelectorAll("dd")];
    expect(values.map((d) => d.textContent)).toEqual(["f00w7z9", "Thành phố Hồ Chí Minh, Việt Nam", dietary]);
    for (const dd of values) {
      expect(dd.className).toContain("wrap-anywhere");
      expect(dd.className).not.toContain("break-all");
    }
  });
});
