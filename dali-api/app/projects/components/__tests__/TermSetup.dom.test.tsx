// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

const confirm = vi.fn();
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/signing/components/IssueTermAgreementsButton", () => ({
  IssueTermAgreementsButton: ({ termId, label }: { termId: string; label: string }) => (
    <button data-term={termId}>{label}</button>
  ),
}));
import { renderDom, getButton, click, typeInto } from "~/test-utils/render";
import { TermSetup } from "../TermSetup";

const fetchMock = vi.fn();
beforeEach(() => {
  confirm.mockReset().mockResolvedValue(true);
  toast.success.mockReset();
  toast.error.mockReset();
  fetchMock.mockReset().mockImplementation(async () => Response.json({ message: "#27w created." }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const field = () => document.body.querySelector<HTMLInputElement>("[aria-label='Term channel name']")!;
const create = () => act(async () => getButton(document.body, "Create").click());

function mount() {
  const view = renderDom(<TermSetup termId="term-1" termCode="27W" />);
  click(getButton(view.container, "Term setup"));
  return view;
}

describe("TermSetup", () => {
  it("starts from the term code and issues agreements for the same term", () => {
    mount();
    expect(field().value).toBe("27w");
    expect(getButton(document.body, "Issue").dataset.term).toBe("term-1");
  });

  it("offers the term code as the name and creates the channel under the edited one", async () => {
    await pick("Create term Slack channel");
    const opts = prompt.mock.calls[0][0];
    expect(opts).toMatchObject({ title: "Create the Slack channel for 27W?", defaultValue: "27w", confirmLabel: "Create" });
    expect(opts.validate(" ")).toBe("Enter a channel name.");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ termId: "term-1", channel: "27w-lab" });
    expect(toast.success).toHaveBeenCalledWith("#27w created.");
    expect(document.body.querySelector("[role='status']")!.textContent).toBe("#27w created.");
  });

  it("creates nothing when declined", async () => {
    confirm.mockResolvedValue(false);
    mount();
    await create();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports the server's reason when it fails", async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: "Slack isn't set up." }, { status: 400 }));
    mount();
    await create();
    expect(toast.error).toHaveBeenCalledWith("Slack isn't set up.");
  });

  it("forgets the last result when the term changes", async () => {
    const view = mount();
    await create();
    view.rerender(<TermSetup termId="term-2" termCode="27S" />);
    expect(field().value).toBe("27s");
    expect(document.body.querySelector("[role='status']")).toBeNull();
  });
});
