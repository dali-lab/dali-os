// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";

const { post, confirm } = vi.hoisted(() => ({ post: vi.fn(), confirm: vi.fn() }));
vi.mock("../../../lib/partner-detail-fetch", () => ({ postPartnerApplicationIntent: post }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { ContractPanel } from "../ContractPanel";

const onChanged = vi.fn();
const show = (state: "NotSent" | "Sent" | "Signed", canSend = true, compact = true) =>
  renderDom(
    <ContractPanel
      applicationId="a1"
      status={{ state, bindingId: "b1", signedAt: null }}
      documents={[]}
      canSend={canSend}
      compact={compact}
      onChanged={onChanged}
    />,
  ).container;
const button = (c: HTMLElement) => [...c.querySelectorAll("button")].find((b) => b.textContent === "Withdraw contract");

beforeEach(() => {
  vi.clearAllMocks();
  confirm.mockResolvedValue(true);
  post.mockResolvedValue({ ok: true });
});

describe("ContractPanel withdraw", () => {
  it.each([true, false])("withdraws a sent contract after confirming (compact: %s)", async (compact) => {
    const c = show("Sent", true, compact);
    await act(async () => click(button(c)!));
    expect(post).toHaveBeenCalledWith("a1", "contract-withdraw", {});
    expect(onChanged).toHaveBeenCalled();
  });

  it("does nothing when not confirmed", async () => {
    confirm.mockResolvedValue(false);
    const c = show("Sent");
    await act(async () => click(button(c)!));
    expect(post).not.toHaveBeenCalled();
  });

  it("shows why it was refused", async () => {
    post.mockResolvedValue({ ok: false, error: "The partner already signed this contract." });
    const c = show("Sent");
    await act(async () => click(button(c)!));
    expect(c.textContent).toContain("The partner already signed this contract.");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("is only offered for a sent contract to someone who can send", () => {
    expect(button(show("NotSent"))).toBeUndefined();
    expect(button(show("Signed"))).toBeUndefined();
    expect(button(show("Sent", false))).toBeUndefined();
  });
});
