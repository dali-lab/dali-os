// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { DomainsCard } from "~/members/components/DomainsCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const addButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Add domain") ?? null;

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
  it("lets Core add a domain on someone else's profile", async () => {
    await mount(false);
    expect(addButton()).not.toBeNull();
  });

  it("hides Add role on your own profile, even for Core", async () => {
    await mount(true);
    expect(addButton()).toBeNull();
    expect(container.textContent).toContain("Engineering");
  });

  it("renders nothing when there are no roles and nothing to add", async () => {
    await mount(false, { eligibilities: [], canManage: false });
    expect(container.textContent).toBe("");
  });

  it("drops the all-assigned note once every domain is taken", async () => {
    await mount(false, { allDomains: [{ id: "d1", displayName: "Engineering" }] });
    expect(container.textContent).not.toContain("All active domains");
    expect(addButton()).toBeNull();
  });

  it("opens and closes the add form from the card heading", async () => {
    await mount(false);
    const addRole = addButton()!;
    await act(async () => addRole.click());
    expect(addButton()).toBeNull();
    const cancel = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancel.click());
    expect(addButton()).not.toBeNull();
  });

  it("keeps Add off until a domain is picked", async () => {
    await mount(false);
    const addRole = addButton()!;
    await act(async () => addRole.click());
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add") as HTMLButtonElement;
    expect(add.getAttribute("aria-disabled")).toBe("true");
  });

  it("moves focus into the add form, closes it on Escape, and hands focus back to Add role", async () => {
    await mount(false);
    const addRole = addButton;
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
    const addRole = addButton;
    await act(async () => addRole()!.click());
    const cancel = [...container.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!;
    await act(async () => cancel.click());
    expect(document.activeElement).toBe(addRole());
  });

  const request = { submittedAt: "2026-11-12T15:00:00.000Z", domainId: null, targetLevel: null, answers: [] };
  const two = [
    { id: "e1", level: "P3", domain: { id: "d1", displayName: "Engineering" } },
    { id: "e2", level: "P1", domain: { id: "d2", displayName: "Design" } },
  ];
  const requestedIn = () => [...container.querySelectorAll("ul")].filter((l) => l.textContent?.includes("requested")).map((l) => l.getAttribute("aria-label"));

  it("marks a request in the domain it names", async () => {
    await mount(false, { eligibilities: two.map((e) => ({ ...e, level: "P1" })), levelUpRequest: { ...request, domainId: "d2" } });
    expect(requestedIn()).toEqual(["Design level"]);
  });

  it("marks a request with no domain on the first one that can still go up", async () => {
    await mount(false, { eligibilities: two, levelUpRequest: request });
    expect(requestedIn()).toEqual(["Design level"]);
  });

  it("lists lab roles above the domains", async () => {
    await mount(true, { roleLabels: ["Core"] });
    expect(container.querySelector("p")!.textContent).toBe("Core");
  });
});
