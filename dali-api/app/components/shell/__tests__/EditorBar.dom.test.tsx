// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { EditorBar } from "~/components/shell/EditorBar";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";

const phone = vi.hoisted(() => ({ value: false }));
vi.mock("~/hooks/useIsMobile", () => ({ useIsMobile: () => phone.value, useMediaQuery: () => false }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  const { items } = usePageMenu();
  return (
    <>
      <div id="status" ref={statusRef} />
      <div id="actions" ref={actionsRef} />
      <ul id="menu">{items.map((i) => i && <li key={i.key}>{i.label}</li>)}</ul>
    </>
  );
}

function mount(node: ReactNode) {
  act(() =>
    root.render(
      <MemoryRouter>
        <PageBarSlotProvider>
          <Bar />
          <main>{node}</main>
        </PageBarSlotProvider>
      </MemoryRouter>,
    ),
  );
}

const text = (sel: string) => container.querySelector(sel)!.textContent;
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label);

beforeEach(() => {
  phone.value = false;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const publish = vi.fn();
const bar = (over: Partial<Parameters<typeof EditorBar>[0]> = {}) => (
  <EditorBar status="Live" hasChanges save="saved" preview={{ to: "/x?preview=1" }} publish={{ label: "Publish changes", onClick: publish }} {...over} />
);

describe("EditorBar", () => {
  it("puts the state in the bar, with Preview and Publish at the right", () => {
    mount(bar());
    expect(text("#status")).toBe("LiveChanges not publishedSaved");
    expect(text("#actions")).toBe("PreviewPublish changes");
    expect(text("main")).toBe("");
    act(() => button("Publish changes")!.click());
    expect(publish).toHaveBeenCalledOnce();
  });

  it("shows no status on a page with nothing to say about it, and its own word for saved", () => {
    mount(<EditorBar save="saved" savedNote="Edited 2 hours ago" />);
    expect(text("#status")).toBe("Edited 2 hours ago");
    mount(<EditorBar save="offline" savedNote="Edited 2 hours ago" />);
    expect(text("#status")).toBe("Offline");
    mount(<EditorBar savedNote="Edited 2 hours ago" />);
    expect(text("#status")).toBe("Edited 2 hours ago");
  });

  it("asks the bar for the trail's room only where there is a Publish or a status to show", () => {
    mount(bar());
    expect(container.querySelector("[data-editor-bar]")).not.toBeNull();
    mount(<EditorBar save="saved" />);
    expect(container.querySelector("[data-editor-bar]")).toBeNull();
  });

  it("keeps Publish in place but off, and says why, when there is nothing to publish", () => {
    publish.mockClear();
    mount(bar({ hasChanges: false, publish: { label: "Publish changes", onClick: publish, disabledReason: "Everything is published." } }));
    expect(text("#status")).toBe("LiveSaved");
    expect(button("Publish changes")!.getAttribute("aria-disabled")).toBe("true");
    act(() => button("Publish changes")!.click());
    expect(publish).not.toHaveBeenCalled();
  });

  it("shows no Publish to someone who can't publish", () => {
    mount(bar({ publish: null }));
    expect(text("#actions")).toBe("Preview");
  });

  it("offers the way back while previewing in place", () => {
    const onClick = vi.fn();
    mount(bar({ preview: { onClick, on: true } }));
    act(() => button("Keep editing")!.click());
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("on a phone keeps Publish in the bar, with Preview in the menu and the state in the page", () => {
    phone.value = true;
    mount(bar());
    expect(text("#status")).toBe("");
    expect(text("#actions")).toBe("SavedPublish changes");
    expect(container.querySelector("#actions .sr-only")!.textContent).toBe("Saved");
    expect(text("#menu")).toBe("Preview");
    expect(text("main")).toBe("LiveChanges not published");
  });
});

describe("a failed save", () => {
  it("keeps Try again clear of Preview on a laptop by hiding the unpublished tag", () => {
    const retry = vi.fn();
    const bar = (save: "error" | "saved") => (
      <EditorBar status="Live" hasChanges save={save} onRetrySave={retry} preview={{ to: "/p" }} publish={{ label: "Publish", onClick: () => {} }} />
    );
    const tag = () => [...container.querySelectorAll("#status span")].find((s) => s.textContent === "Changes not published")!;
    mount(bar("saved"));
    expect(tag().className).not.toContain("hidden");
    mount(bar("error"));
    expect(tag().className).toContain("md:max-xl:hidden");
    act(() => button("Try again")!.click());
    expect(retry).toHaveBeenCalledOnce();
  });
});
