// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageMenuItem } from "~/components/shell/page-menu";

const prompt = vi.fn();
const issue = vi.fn();
const toast = { success: vi.fn(), error: vi.fn() };
const issueFor = vi.fn((_termId: string) => ({ issue, busy: false }));
let rows: PageMenuItem[] = [];
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ prompt }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/signing/components/IssueTermAgreementsButton", () => ({ useIssueTermAgreements: (id: string) => issueFor(id) }));
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarMenuItems: ({ items }: { items: PageMenuItem[] }) => {
    rows = items;
    return null;
  },
}));
import { renderDom } from "~/test-utils/render";
import { TermSetup } from "../TermSetup";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  prompt.mockResolvedValue("27w-lab");
  fetchMock.mockImplementation(async () => Response.json({ message: "#27w-lab created." }));
  vi.stubGlobal("fetch", fetchMock);
  renderDom(<TermSetup termId="term-1" termCode="27W" />);
});
afterEach(() => vi.unstubAllGlobals());

const pick = (label: string) => act(async () => (rows.find((r) => r.label === label) as { onSelect: () => void }).onSelect());

describe("TermSetup", () => {
  it("puts both steps in the page menu, for the board's term", async () => {
    expect(rows.map((r) => r.label)).toEqual(["Create term Slack channel", "Issue term agreements"]);
    await pick("Issue term agreements");
    expect(issueFor).toHaveBeenCalledWith("term-1");
    expect(issue).toHaveBeenCalledOnce();
  });

  it("offers the term code as the name and creates the channel under the edited one", async () => {
    await pick("Create term Slack channel");
    const opts = prompt.mock.calls[0][0];
    expect(opts).toMatchObject({ title: "Create the Slack channel for 27W?", defaultValue: "27w", confirmLabel: "Create" });
    expect(opts.validate(" ")).toBe("Enter a channel name.");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ termId: "term-1", channel: "27w-lab" });
    expect(toast.success).toHaveBeenCalledWith("#27w-lab created.");
  });

  it("creates nothing when cancelled", async () => {
    prompt.mockResolvedValue(null);
    await pick("Create term Slack channel");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports the server's reason when it fails", async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: "Slack isn't set up." }, { status: 400 }));
    await pick("Create term Slack channel");
    expect(toast.error).toHaveBeenCalledWith("Slack isn't set up.");
  });
});
