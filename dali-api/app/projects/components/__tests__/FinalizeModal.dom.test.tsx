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
vi.mock("~/components/ui/floating", () => ({
  Select: ({
    ariaLabel,
    value,
    disabled,
    options,
    onChange,
  }: {
    ariaLabel: string;
    value: string;
    disabled?: boolean;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
  }) => (
    <div role="group" aria-label={ariaLabel} data-value={value}>
      {options.map((o) => (
        <button key={o.value} type="button" disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
}));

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

const piValue = (c: HTMLElement) => c.querySelector('[aria-label="PI"]')!.getAttribute("data-value");

async function pick(c: HTMLElement, label: string) {
  await act(async () => getButton(c.querySelector('[aria-label="PI"]')!, label).click());
}

describe("FinalizeModal PI", () => {
  it("shows the current PI", () => {
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    expect(piValue(container)).toBe("u-grace");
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
    expect(piValue(container)).toBe("u-ada");
    expect(revalidate).toHaveBeenCalled();
  });

  it("sends null when the PI is cleared", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ saved: true }), { status: 200 }));
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await pick(container, "No PI");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).piUserId).toBeNull();
  });

  it("puts the old PI back and shows the error when the save fails", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "A PI must be a Core member." }), { status: 400 }),
    );
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await pick(container, "Ada Lovelace");
    expect(piValue(container)).toBe("u-grace");
    expect(container.textContent).toContain("A PI must be a Core member.");
    expect(revalidate).not.toHaveBeenCalled();
  });
});
