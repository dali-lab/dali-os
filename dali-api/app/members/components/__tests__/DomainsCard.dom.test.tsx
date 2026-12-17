// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { DomainsCard } from "~/members/components/MemberProfileView";
import { CARD_PRESSABLE } from "~/members/components/profile-styles";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(isSelf: boolean, extra: Record<string, unknown> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          DialogProvider,
          null,
          createElement(DomainsCard, {
            memberName: "Admin User",
            levelUpRequest: null,
            eligibilities: [{ id: "e1", level: "P1", domain: { id: "d1", displayName: "Engineering" } }] as never,
            allDomains: [
              { id: "d1", displayName: "Engineering" },
              { id: "d2", displayName: "Design" },
            ],
            canManage: true,
            isSelf,
            allowedLevels: ["P1", "P2", "P3"],
            ...extra,
          }),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

describe("DomainsCard", () => {
  it("lets Core add a role on someone else's profile", async () => {
    await mount(false);
    expect(container.textContent).toContain("Add role");
  });

  it("presses Add role in and rings it in the accent on keyboard focus", async () => {
    await mount(false);
    const addRole = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Add role"))!;
    expect(addRole.className).toContain(CARD_PRESSABLE);
  });

  it("hides Add role on your own profile, even for Core", async () => {
    await mount(true);
    expect(container.textContent).not.toContain("Add role");
    expect(container.textContent).toContain("Engineering");
  });

  it("renders nothing when there are no roles and nothing to add", async () => {
    await mount(false, { eligibilities: [], canManage: false });
    expect(container.textContent).toBe("");
  });

  it("drops the all-assigned note once every domain is taken", async () => {
    await mount(false, { allDomains: [{ id: "d1", displayName: "Engineering" }] });
    expect(container.textContent).not.toContain("All active domains");
    expect(container.textContent).not.toContain("Add role");
  });

  it("opens Add role with a plain Add button that waits for a domain", async () => {
    await mount(false);
    const addRole = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Add role"))!;
    await act(async () => addRole.click());
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add") as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(document.body.textContent).not.toContain("Select a domain first");
  });
});
