// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ClusterHub } from "../ClusterHub";
import { CORE_SETTINGS_CLUSTER } from "~/core/coreNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ClusterHub", () => {
  it("keeps the hub name for screen readers without showing it", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() =>
      root.render(
        <MemoryRouter>
          <ClusterHub cluster={CORE_SETTINGS_CLUSTER} />
        </MemoryRouter>,
      ),
    );
    const heading = host.querySelector("h1")!;
    expect(heading.textContent).toBe(CORE_SETTINGS_CLUSTER.label);
    expect(heading.className).toContain("sr-only");
    act(() => root.unmount());
    host.remove();
  });
});
