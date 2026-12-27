// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

vi.mock("../application/ContractPanel", () => ({ ContractPanel: () => null }));

import { PartnerApplicationModal } from "../PartnerApplicationModal";

const detail = {
  application: {
    id: "a1", title: "Kiosk", iconEmoji: null, stage: "Deciding", resultingProjectId: null, piUserId: null, source: "Form", summary: "",
    applicant: { id: "c1", name: "Ada", email: "ada@example.com" }, partner: null, nextStep: "Call", nextStepDueAt: null, holdUntil: null,
    targetTerms: [], domains: [{ id: "d1", domainId: "eng", domainName: "Engineering", expectedMembers: 2, expectedChallenges: null }],
    fundingType: null, feeCents: null, legalEntityName: "Acme", legalEntityAddress: null, paymentSchedule: null, evalRubric: null, interviewRating: null,
    meetings: [], meetingRequests: [], sowState: "Draft", contractBindingId: null, continuesProject: null,
  },
  activities: [], actorNames: {}, emailThreads: [], formAnswers: [], contract: {}, contractDocuments: [], coreMembers: [],
};

let onClose: ReturnType<typeof vi.fn<() => void>>;
let answerSave: () => Response;
beforeEach(() => {
  onClose = vi.fn();
  answerSave = () => Response.json({ ok: true, url: "/x" });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string }) => (init?.method === "POST" ? answerSave() : Response.json(detail))));
});
afterEach(() => vi.unstubAllGlobals());

async function open(tab?: string) {
  renderDom(
    <MemoryRouter><ToastProvider><DialogProvider>
      <PartnerApplicationModal card={{ id: "a1" }} canEdit domainOptions={[]} termOptions={[]} onClose={onClose} onChanged={() => {}} />
    </DialogProvider></ToastProvider></MemoryRouter>,
  );
  await act(async () => {});
  if (tab) await act(async () => getButton(document.querySelector("[aria-label='Application sections']")!, tab).click());
}
const input = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label='${label}']`)!;
const edit = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  act(() => el.focus());
  typeInto(el, value);
};
const blur = () => act(async () => (document.activeElement as HTMLElement).blur());
const clickX = () => act(async () => document.querySelector<HTMLElement>("button[aria-label='Close']")!.click());
const escape = () => act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
const asked = () => document.body.textContent!.includes("Discard");

describe("closing an application's dialog", () => {
  it.each([["the X", clickX], ["Escape", escape]] as const)("asks before %s drops text that isn't saved", async (_name, close) => {
    await open("Details");
    edit(input("Legal entity name"), "Acme Labs");
    await close();
    expect(asked()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks while a next step is still being typed", async () => {
    await open();
    edit(input("Next step"), "Send the contract");
    await escape();
    expect(asked()).toBe(true);
  });

  it.each([
    ["Next step", "Send the contract"],
    ["Expected members for Engineering", "4"],
  ])("closes at once after %s saved on its own", async (label, value) => {
    await open();
    edit(input(label), value);
    await blur();
    expect(input(label).value).toBe(value);
    await clickX();
    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes at once after the deal terms were saved", async () => {
    await open("Details");
    edit(input("Legal entity name"), "Acme Labs");
    await act(async () => getButton(document.body, "Save deal terms").click());
    expect(input("Legal entity name").value).toBe("Acme Labs");
    await escape();
    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes at once after the evaluation was saved", async () => {
    await open("Evaluation");
    edit(document.querySelector<HTMLTextAreaElement>("textarea")!, "Strong team");
    await act(async () => getButton(document.body, "Save evaluation").click());
    await escape();
    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("still asks when saving the deal terms was refused", async () => {
    answerSave = () => Response.json({ error: "Invalid fee." }, { status: 400 });
    await open("Details");
    edit(input("Legal entity name"), "Acme Labs");
    await act(async () => getButton(document.body, "Save deal terms").click());
    expect(document.body.textContent).toContain("Invalid fee.");
    await escape();
    expect(asked()).toBe(true);
  });
});

it("says why when the icon can't be changed", async () => {
  answerSave = () => Response.json({ error: "That application no longer exists." }, { status: 400 });
  await open();
  await act(async () => getButton(document.body, "Add icon").click());
  await act(async () => getButton(document.body, "🚀").click());
  expect(document.querySelector("[role=alert]")?.textContent).toContain("That application no longer exists.");
});
