// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const revalidate = vi.fn();
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate, state: "idle" }) }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: () => null,
}));
vi.mock("~/mentorship/components/PairingReviewPanel", () => ({ PairingReviewPanel: () => null }));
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

function mount(pi: { userId: string; name: string } | null = null) {
  return renderDom(
    <FinalizeModal
      open
      onClose={() => {}}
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
