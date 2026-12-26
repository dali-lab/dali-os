// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { ImpersonateButton } from "../admin-shared";
import { renderDom } from "~/test-utils/render";

const user = { id: "u1", firstName: "Ada", lastName: "Lee", email: "ada@x.edu" };
const press = (el: Element) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });

describe("ImpersonateButton", () => {
  const submit = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLFormElement.prototype.submit = submit;
  });

  it("asks by name, then posts that person", async () => {
    confirm.mockResolvedValue(true);
    const { container } = renderDom(<ImpersonateButton user={user} />);
    await press(container.querySelector("button")!);
    expect(confirm.mock.calls[0]![0].title).toBe("Log in as Ada Lee?");
    expect(submit).toHaveBeenCalledOnce();
    expect(container.querySelector<HTMLInputElement>("input[name=userId]")!.value).toBe("u1");
  });

  it("stays put when the answer is no", async () => {
    confirm.mockResolvedValue(false);
    const { container } = renderDom(<ImpersonateButton user={user} />);
    await press(container.querySelector("button")!);
    expect(submit).not.toHaveBeenCalled();
  });

  it("can be reached on your own row, and does nothing", async () => {
    const { container } = renderDom(<ImpersonateButton user={user} disabled />);
    const button = container.querySelector("button")!;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await press(button);
    expect(confirm).not.toHaveBeenCalled();
  });
});
