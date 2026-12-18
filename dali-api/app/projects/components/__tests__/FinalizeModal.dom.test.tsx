// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const revalidate = vi.fn();
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate, state: "idle" }) }));
const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ModalHeader: () => null,
}));
vi.mock("~/mentorship/components/PairingReviewPanel", () => ({ PairingReviewPanel: () => null }));
vi.mock("../PromoteMentorsNotice", () => ({ PromoteMentorsNotice: () => null, useNonP3Mentors: () => [] }));
import { renderDom, getButton } from "~/test-utils/render";
import { FinalizeModal } from "../FinalizeModal";

const fetchMock = vi.fn();
let postResponse: () => Response;
let slackWelcome: { postedAt: string | null; editable: boolean } | null;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const postBody = (i = 0) => JSON.parse(posts()[i][1].body);

beforeEach(() => {
  fetchMock.mockReset();
  revalidate.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  postResponse = () => json({ saved: true });
  slackWelcome = null;
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? postResponse() : json({ slackWelcome }),
  );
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
    const { container } = mount();
    await pick(container, "Ada Lovelace");
    expect(posts()).toHaveLength(1);
    expect(posts()[0][0]).toBe("/api/staffing/finalize");
    expect(postBody()).toEqual({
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
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await act(async () => getButton(container, "No PI").click());
    expect(postBody().piUserId).toBeNull();
  });

  it("puts the old PI back and shows the error when the save fails", async () => {
    postResponse = () => json({ error: "A PI must be a Core member." }, 400);
    const { container } = mount({ userId: "u-grace", name: "Grace Hopper" });
    await pick(container, "Ada Lovelace");
    expect(piValue(container)).toBe("Grace Hopper");
    expect(container.textContent).toContain("A PI must be a Core member.");
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe("FinalizeModal earlier Slack welcome", () => {
  async function mountLoaded() {
    const r = mount();
    await act(async () => {});
    return r;
  }
  const finalize = (c: HTMLElement) => act(async () => getButton(c, "Finalize").click());
  const radio = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("[role='radio']")).find(
      (b) => b.textContent === label,
    )!;

  it("asks the server about an earlier welcome for this cycle and project", async () => {
    await mountLoaded();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/staffing/finalize?cycleId=cyc-1&projectId=proj-1",
      { credentials: "include" },
    );
  });

  it("offers no choice and sends no mode when nothing was posted", async () => {
    postResponse = () => json({ results: {} });
    const { container } = await mountLoaded();
    expect(container.textContent).not.toContain("A welcome was already posted");
    await finalize(container);
    expect(postBody()).not.toHaveProperty("slackWelcome");
  });

  it("defaults to editing the earlier post", async () => {
    slackWelcome = { postedAt: "2026-12-01T00:00:00.000Z", editable: true };
    postResponse = () => json({ results: {} });
    const { container } = await mountLoaded();
    expect(container.textContent).toContain("A welcome was already posted");
    await finalize(container);
    expect(postBody().slackWelcome).toBe("edit");
  });

  it("sends new when the lead picks posting a new one", async () => {
    slackWelcome = { postedAt: "2026-12-01T00:00:00.000Z", editable: true };
    postResponse = () => json({ results: {} });
    const { container } = await mountLoaded();
    await act(async () => radio("Post a new one").click());
    await finalize(container);
    expect(postBody().slackWelcome).toBe("new");
  });

  it("posts a new one when the earlier post can't be edited", async () => {
    slackWelcome = { postedAt: null, editable: false };
    postResponse = () => json({ results: {} });
    const { container } = await mountLoaded();
    expect(radio("Edit that post").disabled).toBe(true);
    expect(container.textContent).toContain("The earlier post can't be edited");
    await finalize(container);
    expect(postBody().slackWelcome).toBe("new");
  });

  it("checks again after a run so the next run can edit the new post", async () => {
    postResponse = () => json({ results: {} });
    const { container } = await mountLoaded();
    const gets = () => fetchMock.mock.calls.filter(([, init]) => init?.method !== "POST").length;
    expect(gets()).toBe(1);
    await finalize(container);
    expect(gets()).toBe(2);
  });
});
