// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import { TemplatePicker } from "../TemplatePicker";

afterEach(() => vi.unstubAllGlobals());

it("says so and stays open when a document can't be made from the template", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Response("{}", { status: 403 }) : Response.json({ templates: [{ id: "t1", title: "Kickoff", iconEmoji: null }] }),
    ),
  );
  renderDom(
    <DialogProvider>
      <TemplatePicker open onClose={() => {}} target={{ targetWorkspaceType: "Lab" }} />
    </DialogProvider>,
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const row = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Kickoff"))!;
  await act(async () => row.click());
  expect(document.body.textContent).toContain("Couldn't create the document");
  expect(document.body.textContent).toContain("Kickoff");
});
