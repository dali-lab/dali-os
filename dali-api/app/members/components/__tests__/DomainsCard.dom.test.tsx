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
    expect(container.querySelector('button[aria-label="Add role"]')).not.toBeNull();
  });

  it("presses Add role in and rings it in the accent on keyboard focus", async () => {
    await mount(false);
    const addRole = container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]')!;
    expect(addRole.className).toContain(CARD_PRESSABLE);
  });

  it("hides Add role on your own profile, even for Core", async () => {
    await mount(true);
    expect(container.querySelector('button[aria-label="Add role"]')).toBeNull();
    expect(container.textContent).toContain("Engineering");
  });

  it("renders nothing when there are no roles and nothing to add", async () => {
    await mount(false, { eligibilities: [], canManage: false });
    expect(container.textContent).toBe("");
  });

  it("says None yet when someone has no roles, until Core starts adding one", async () => {
    await mount(false, { eligibilities: [] });
    expect(container.textContent).toContain("None yet");
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]')!.click());
    expect(container.textContent).not.toContain("None yet");
  });

  it("drops the all-assigned note once every domain is taken", async () => {
    await mount(false, { allDomains: [{ id: "d1", displayName: "Engineering" }] });
    expect(container.textContent).not.toContain("All active domains");
    expect(container.querySelector('button[aria-label="Add role"]')).toBeNull();
  });

  it("adds a role from the card header's text action, like Work experience, with no dashed box", async () => {
    await mount(false);
    const addRole = container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]')!;
    expect(addRole.textContent).toBe("+ Add");
    expect(container.innerHTML).not.toContain("border-dashed");
    await act(async () => addRole.click());
    expect(container.querySelector('button[aria-label="Add role"]')).toBeNull();
    const cancel = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancel.click());
    expect(container.querySelector('button[aria-label="Add role"]')).not.toBeNull();
  });

  it("opens Add role with a plain Add button that waits for a domain", async () => {
    await mount(false);
    const addRole = container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]')!;
    await act(async () => addRole.click());
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add") as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(document.body.textContent).not.toContain("Select a domain first");
  });

  it("moves focus into the add form, closes it on Escape, and hands focus back to Add role", async () => {
    await mount(false);
    const addRole = () => container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]');
    await act(async () => addRole()!.click());
    const form = container.querySelector("form")!;
    expect(form.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toContain("Select a domain");
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector("form")).toBeNull();
    expect(document.activeElement).toBe(addRole());
  });

  it("hands focus back to Add role after Cancel", async () => {
    await mount(false);
    const addRole = () => container.querySelector<HTMLButtonElement>('button[aria-label="Add role"]');
    await act(async () => addRole()!.click());
    const cancel = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancel.click());
    expect(document.activeElement).toBe(addRole());
  });
});
