// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { WalletPassRow } from "~/members/components/MemberProfileView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(props: Parameters<typeof WalletPassRow>[0]) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DialogProvider, null, createElement(WalletPassRow, props)) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

describe("WalletPassRow", () => {
  it("offers both wallets and a reset on your own profile", async () => {
    await mount({ wallet: { apple: true, google: true }, isSelf: true, canRevoke: true });
    const text = container.textContent ?? "";
    expect(text).toContain("Check-in pass");
    expect(container.querySelector('a[href="/api/wallet/apple/pass"]')?.textContent).toBe("Apple Wallet");
    expect(text).toContain("Google Wallet");
    expect(text).toContain("Reset");
  });

  it("drops the not-set-up explanation when no wallet is configured", async () => {
    await mount({ wallet: { apple: false, google: false }, isSelf: true, canRevoke: true });
    expect(container.textContent).not.toContain("set up");
    expect(container.textContent).not.toContain("Wallet");
    expect(container.textContent).toContain("Reset");
  });

  it("gives Core only a revoke on someone else's profile", async () => {
    await mount({ wallet: null, isSelf: false, canRevoke: true });
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Revoke"]);
  });

  it("keeps Reset in the card's ink rather than red, quieter than the wallet links", async () => {
    await mount({ wallet: { apple: true, google: false }, isSelf: true, canRevoke: true });
    const reset = [...container.querySelectorAll("button")].find((b) => b.textContent === "Reset")!;
    expect(reset.className).not.toContain("destructive");
    expect(reset.className).toContain("font-medium");
    expect(reset.className).not.toContain("font-semibold");
  });
});
