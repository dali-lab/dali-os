// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPalette } from "../CommandPalette";
import type { RoleFlags } from "~/lib/nav-areas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView ??= () => {};

let container: HTMLDivElement;
let root: Root;

function mount(props: { flags?: Record<string, boolean>; roles?: Partial<RoleFlags>; onOpen?: () => void }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const { roles, ...rest } = props;
  act(() =>
    root.render(
      createElement(CommandPalette, {
        open: true,
        onClose: () => {},
        focusMode: false,
        onOpen: () => {},
        ...rest,
        ...(roles ? { roles: { ...baseRoles, ...roles } } : {}),
      }),
    ),
  );
}

const baseRoles: RoleFlags = {
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInterviewer: false,
  canViewForms: false,
  canViewStaffing: false,
  hasHiringAccess: false,
  hasActiveHiringAccess: false,
  isLabMentor: false,
  isInstructor: false,
  hasAlumniView: false,
};

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const row = (title: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button[data-idx]")].find((b) => b.textContent?.includes(title));

describe("CommandPalette New expense", () => {
  it("is absent for alumni", () => {
    mount({ roles: { hasAlumniView: true } });
    expect(row("New expense")).toBeUndefined();
  });

  it("opens the Expenses page for a member", () => {
    const onOpen = vi.fn();
    mount({ roles: {}, onOpen });
    act(() => row("New expense")!.click());
    expect(onOpen).toHaveBeenCalledWith("/expenses", "Expenses", false);
  });
});

describe("CommandPalette Groups", () => {
  it("opens the Groups tab for a current member", () => {
    const onOpen = vi.fn();
    mount({ roles: {}, onOpen });
    act(() => row("Groups")!.click());
    expect(onOpen).toHaveBeenCalledWith("/members/groups", "Groups", false);
  });

  it("is absent in the alumni view", () => {
    mount({ roles: { hasAlumniView: true } });
    expect(row("Groups")).toBeUndefined();
  });
});

describe("CommandPalette CE credit", () => {
  it("opens CE credit for someone who owes it", () => {
    const onOpen = vi.fn();
    mount({ roles: { owesCeCredit: true }, onOpen });
    act(() => row("CE credit")!.click());
    expect(onOpen).toHaveBeenCalledWith("/education/ce-credit", "CE credit", false);
  });

  it("is absent for someone exempt", () => {
    mount({ roles: { owesCeCredit: false } });
    expect(row("CE credit")).toBeUndefined();
  });
});

describe("CommandPalette Warnings", () => {
  const flags = { "mentorship-warnings": true };

  it("opens Warnings for Core", () => {
    const onOpen = vi.fn();
    mount({ roles: { isCore: true }, flags, onOpen });
    act(() => row("Warnings")!.click());
    expect(onOpen).toHaveBeenCalledWith("/mentorship/warnings", "Warnings", false);
  });

  it.each([
    ["for a mentor", { isLabMentor: true }, flags],
    ["while warnings are off", { isCore: true }, {}],
  ])("is absent %s", (_, roles, given) => {
    mount({ roles, flags: given });
    expect(row("Warnings")).toBeUndefined();
  });
});
