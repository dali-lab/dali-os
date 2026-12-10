// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, redirect } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DuplicateJourneyButton } from "../DuplicateJourneyButton";
import { NoEditAccess } from "../NoEditAccess";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let posted: unknown[] = [];
let reply: () => unknown;

async function mount(node: ReactNode) {
  const Stub = createRoutesStub([
    { path: "/journeys/web/src", Component: () => node },
    {
      path: "/journeys/:domain/:journeyId/edit",
      Component: () => createElement("p", null, "Editor"),
      action: async ({ request }) => {
        posted.push(await request.json());
        return reply();
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/journeys/web/src"] }))),
  );
}

const button = () =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Duplicat"))!;
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));

beforeEach(() => {
  posted = [];
  reply = () => redirect("/journeys/web/copy/edit");
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("DuplicateJourneyButton", () => {
  it("asks the journey's editor route to duplicate, then opens the copy", async () => {
    await mount(<DuplicateJourneyButton domainSlug="web" journeyId="src" />);
    expect(button().textContent).toBe("Duplicate");
    await act(async () => button().click());
    await settle();
    expect(posted).toEqual([{ intent: "duplicate" }]);
    expect(container.textContent).toBe("Editor");
  });

  it("shows why a duplicate was refused", async () => {
    reply = () => ({ ok: false, error: "You can't duplicate journeys in this domain." });
    await mount(<DuplicateJourneyButton domainSlug="web" journeyId="src" />);
    await act(async () => button().click());
    await settle();
    expect(document.body.textContent).toContain("You can't duplicate journeys in this domain.");
  });

  it("can be held off with a reason", async () => {
    await mount(<DuplicateJourneyButton domainSlug="web" journeyId="src" disabled title="Wait for your changes to save" />);
    expect(button().disabled).toBe(true);
    expect(button().title).toBe("Wait for your changes to save");
  });
});

describe("NoEditAccess", () => {
  const screen = (duplicate?: ReactNode) => (
    <NoEditAccess journeyName="Miniseries" owners={[]} backHref="/journeys/web" viewHref="/journeys/web/src" duplicate={duplicate} />
  );

  it("offers Duplicate when given one", async () => {
    await mount(screen(<DuplicateJourneyButton domainSlug="web" journeyId="src" />));
    expect(button()).toBeDefined();
  });

  it("shows no Duplicate otherwise", async () => {
    await mount(screen());
    expect(button()).toBeUndefined();
  });
});
