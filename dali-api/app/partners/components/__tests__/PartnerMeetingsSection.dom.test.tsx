// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PartnerMeetingsSection } from "../PartnerMeetingsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(props: Partial<Parameters<typeof PartnerMeetingsSection>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(
      createElement(PartnerMeetingsSection, {
        meetings: { upcoming: [], past: [] },
        pendingRequests: [],
        declinedRequests: [],
        ...props,
      }),
    );
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PartnerMeetingsSection", () => {
  it("tells a teammate who arranges meetings, with no request button", () => {
    mount({ hint: "Sam Second arranges meetings for this application." });
    expect(container.textContent).toContain("Sam Second arranges meetings for this application.");
    expect(container.textContent).not.toContain("Request a meeting");
  });

  it("offers the request button to the submitter and shows no hint", () => {
    mount({ onRequest: () => {} });
    expect(container.textContent).toContain("Request a meeting");
    expect(container.textContent).not.toContain("arranges meetings");
  });
});
