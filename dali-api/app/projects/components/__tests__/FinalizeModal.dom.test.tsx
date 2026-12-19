// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const revalidate = vi.fn();
vi.mock("react-router", () => ({
  useRevalidator: () => ({ revalidate, state: "idle" }),
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("~/components/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <header>
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </header>
  ),
}));
vi.mock("../PromoteMentorsNotice", () => ({ PromoteMentorsNotice: () => null, useNonP3Mentors: () => [] }));
import { renderDom, getButton } from "~/test-utils/render";
import { FinalizeModal } from "../FinalizeModal";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  revalidate.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function mount(pi: { userId: string; name: string } | null = null, onClose: () => void = () => {}) {
  return renderDom(
    <FinalizeModal
      open
      onClose={onClose}
      cycleId="cyc-1"
      termId="term-1"
      projectId="proj-1"
      projectName="Atlas"
      pi={pi}
      coreMembers={[
        { userId: "u-ada", name: "Ada Lovelace" },
        { userId: "u-grace", name: "Grace Hopper" },
      ]}
    />,
  );
}

const piInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>("input[role='combobox']")!;
const piValue = (c: HTMLElement) => piInput(c).value;

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    input.focus();
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pick(c: HTMLElement, name: string) {
  typeInto(piInput(c), name.slice(0, 3));
  const option = Array.from(document.querySelectorAll("button[role='option']")).find((o) =>
    o.textContent?.includes(name),
  )!;
  await act(async () => option.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

describe("FinalizeModal PI", () => {
  it("shows the current PI", () => {
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    expect(piValue(container)).toBe("Grace Hopper");
  });

  it("saves a new PI right away as a fields-only save", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ saved: true }), { status: 200 }));
    const { container } = mount();
    await pick(container, "Ada Lovelace");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/staffing/finalize");
    expect(JSON.parse(init.body)).toEqual({
      cycleId: "cyc-1",
      projectId: "proj-1",
      automations: [],
      saveFieldsOnly: true,
      piUserId: "u-ada",
    });
    expect(piValue(container)).toBe("Ada Lovelace");
    expect(revalidate).toHaveBeenCalled();
  });

  it("sends null when the PI is cleared", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ saved: true }), { status: 200 }));
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await act(async () => getButton(container, "No PI").click());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).piUserId).toBeNull();
  });

  it("puts the old PI back and shows the error when the save fails", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "A PI must be a Core member." }), { status: 400 }),
    );
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await pick(container, "Ada Lovelace");
    expect(piValue(container)).toBe("Grace Hopper");
    expect(container.textContent).toContain("A PI must be a Core member.");
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe("FinalizeModal finalize flow", () => {
  const ok = () =>
    new Response(JSON.stringify({ results: { assignments: { status: "ok", message: "done" } } }), { status: 200 });
  const start = async (c: HTMLElement) =>
    act(async () => {
      getButton(c, "Finalize").click();
    });
  const confirm = async (c: HTMLElement) =>
    act(async () => {
      getButton(c, "Finalize now").click();
    });

  it("asks for a calm blue confirmation before running anything", async () => {
    const { container } = mount();
    await start(container);
    expect(fetchMock).not.toHaveBeenCalled();
    const btn = getButton(container, "Finalize now");
    expect(btn.className).toContain("os-role-blue");
    expect(btn.className).not.toMatch(/destructive|red/);
    expect(container.innerHTML).not.toMatch(/destructive/);
  });

  it("goes back from the confirmation without running", async () => {
    const { container } = mount();
    await start(container);
    await act(async () => getButton(container, "Back").click());
    expect(getButton(container, "Finalize")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lands on a finalized view and stays open after a clean run", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(ok());
    const onClose = vi.fn();
    const { container } = mount(null, onClose);
    await start(container);
    await confirm(container);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    vi.useRealTimers();
    expect(revalidate).toHaveBeenCalled();
    expect(container.textContent).toContain("Atlas is finalized");
    expect(onClose).not.toHaveBeenCalled();
    const link = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Review pairings");
    expect(link?.getAttribute("href")).toBe("/projects/proj-1?tab=mentorship");
    await act(async () => getButton(container, "Done").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays on the form to show a failed step", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ results: { slack: { status: "error", message: "nope" } } }), { status: 200 }),
    );
    const onClose = vi.fn();
    const { container } = mount(null, onClose);
    await start(container);
    await confirm(container);
    expect(onClose).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("is finalized");
    expect(container.textContent).toContain("nope");
  });
});
