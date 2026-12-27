// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";

const post = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/partner-detail-fetch", () => ({ postPartnerApplicationIntent: post }));
vi.mock("~/components/MentionTextInput", () => ({
  MentionTextInput: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <button type="button" data-testid="note" onClick={() => onChange("Called them")}>{value}</button>
  ),
}));
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom } from "~/test-utils/render";
import { ActivityTab } from "../ActivityTab";

const changed = vi.fn();
function mount(props: { card?: boolean; canEdit?: boolean }) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <ToastProvider><DialogProvider><ActivityTab applicationId="a1" activities={[]} actorNames={{}} canEdit onChanged={changed} {...props} /></DialogProvider></ToastProvider> },
  ]);
  return renderDom(<Stub />).container;
}
const note = () => document.querySelector<HTMLElement>("[data-testid=note]");

beforeEach(() => {
  changed.mockReset();
  post.mockReset().mockResolvedValue({ ok: true });
});

describe("ActivityTab", () => {
  it("is a card titled Activity whose note box opens from Add note and closes once saved", async () => {
    const root = mount({ card: true });
    expect(root.querySelector("h2")!.textContent).toBe("Activity");
    expect(note()).toBeNull();
    click(getButton(root, "Add note"));
    click(note()!);
    const save = [...root.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Add note").at(-1)!;
    await act(async () => save.click());
    expect(post).toHaveBeenCalledWith("a1", "note", { body: "Called them" });
    expect(changed).toHaveBeenCalledOnce();
    expect(note()).toBeNull();
  });

  it("keeps the box open in the dialog, and offers no note without edit rights", () => {
    mount({});
    expect(note()).not.toBeNull();
    document.body.innerHTML = "";
    expect(mount({ card: true, canEdit: false }).textContent).not.toContain("Add note");
  });
});
