// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { WalletPassRow } from "~/members/components/WalletPassRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount() {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DialogProvider, null, createElement(WalletPassRow)) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

describe("WalletPassRow", () => {
  it("asks before revoking", async () => {
    await mount();
    const revoke = [...container.querySelectorAll("button")].find((b) => b.textContent === "Revoke")!;
    await act(async () => revoke.click());
    expect(document.body.textContent).toContain("Revoke this member's wallet pass?");
  });
});
