// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";

const { data, submit, prompt } = vi.hoisted(() => ({ data: { current: {} as unknown }, submit: vi.fn(), prompt: vi.fn() }));
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useLoaderData: () => data.current,
  useActionData: () => undefined,
  useSubmit: () => submit,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ prompt }), useConfirmSubmit: () => vi.fn() }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/editor/ManagedEditorShell", () => ({ ManagedEditorShell: () => null, RestoreVersionButton: () => null }));
vi.mock("~/signing/routes/core.agreements.$id", () => ({}));

import { BindingsPanel } from "./SigningDocumentDetail";

function show(binding: object, document: object = {}) {
  data.current = {
    rosters: { b1: { signed: [], outstanding: ["Ada Lovelace"] } },
    document: {
      id: "d1",
      name: "Mentor Agreement",
      archivedAt: null,
      bindings: [
        { id: "b1", scopeKey: "term:t1", rescindedAt: null, rescindNote: null, cycle: null, term: { code: "27W" }, version: { id: "v1", versionNumber: 1 }, signatures: [], ...binding },
      ],
      ...document,
    },
  };
  return renderDom(<BindingsPanel />).container;
}
const rescindButton = (c: HTMLElement) =>
  [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Rescind"));

beforeEach(() => vi.clearAllMocks());

describe("BindingsPanel rescind", () => {
  it("submits the binding with the reason, including an empty one", async () => {
    for (const note of ["Typo", ""]) {
      prompt.mockResolvedValueOnce(note);
      const c = show({});
      await act(async () => click(rescindButton(c)!));
      expect(submit).toHaveBeenLastCalledWith({ intent: "rescind", bindingId: "b1", note }, { method: "post" });
    }
  });

  it("does nothing when the dialog is cancelled", async () => {
    prompt.mockResolvedValueOnce(null);
    const c = show({});
    await act(async () => click(rescindButton(c)!));
    expect(submit).not.toHaveBeenCalled();
  });

  it("shows a rescinded binding with its reason, and nobody outstanding", () => {
    const c = show({ rescindedAt: "2026-12-22T15:00:00Z", rescindNote: "Typo" });
    expect(rescindButton(c)).toBeUndefined();
    expect(c.textContent).toContain("Reason: Typo");
    expect(c.textContent).not.toContain("Ada Lovelace");
  });

  it("offers no rescind for hiring cycles, partner contracts or archived agreements", () => {
    expect(rescindButton(show({ scopeKey: "cycle:c1" }))).toBeUndefined();
    expect(rescindButton(show({ scopeKey: "partner-app:a1" }))).toBeUndefined();
    expect(rescindButton(show({}, { archivedAt: "2026-12-22T15:00:00Z" }))).toBeUndefined();
  });
});
