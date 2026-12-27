// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { click, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/mentorship/components/PairingReviewPanel", () => ({ PairingReviewPanel: () => null }));
vi.mock("../PromoteMentorsNotice", () => ({ PromoteMentorsNotice: () => null, useNonP3Mentors: () => [] }));
import { FinalizeModal } from "../FinalizeModal";

const onClose = vi.fn();
let reply: () => Response;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
const slack = () => document.querySelector<HTMLInputElement>("#finalize-slack-channel")!;
const asks = () => document.body.textContent!.includes("Discard changes?");

beforeEach(() => {
  onClose.mockReset();
  reply = () => Response.json({ saved: true });
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? reply() : Response.json({ slackWelcome: null }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function mountAndEdit() {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <FinalizeModal
          open
          onClose={onClose}
          cycleId="c1"
          termId="t1"
          projectId="p1"
          projectName="Atlas"
          defaultSlackChannel="atlas"
          defaultGithubSlug="atlas"
          pi={null}
          coreMembers={[]}
        />
      ),
    },
  ]);
  renderDom(
    <DialogProvider>
      <Stub initialEntries={["/"]} />
    </DialogProvider>,
  );
  await settle();
  typeInto(slack(), "atlas-27w");
  await settle();
}

async function press(label: string) {
  click(button(label)!);
  await settle();
}
async function close() {
  click(document.querySelector("[aria-label=Close]")!);
  await settle();
}

describe("closing Finalize", () => {
  it("closes without asking once the fields are saved, and says they are", async () => {
    await mountAndEdit();
    await press("Save fields");
    expect(button("Save fields")).toBeUndefined();
    expect(document.body.textContent).toContain("Saved.");
    await close();
    expect(asks()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks while an edit isn't saved", async () => {
    await mountAndEdit();
    await close();
    expect(asks()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("still asks after a refused save", async () => {
    reply = () => Response.json({ error: "That name is taken." }, { status: 409 });
    await mountAndEdit();
    await press("Save fields");
    expect(document.body.textContent).toContain("That name is taken.");
    await close();
    expect(asks()).toBe(true);
  });

  it("goes back to the saved name on Cancel, not the one it opened with", async () => {
    await mountAndEdit();
    await press("Save fields");
    typeInto(slack(), "other");
    await press("Cancel");
    expect(slack().value).toBe("atlas-27w");
  });

  it.each([
    ["ok", false],
    ["error", true],
  ])("after a run whose Slack step was %s, asks: %s", async (status, expected) => {
    reply = () => Response.json({ results: { slack: { status, message: "Channel" } } });
    await mountAndEdit();
    await press("Finalize");
    await close();
    expect(asks()).toBe(expected);
  });
});
