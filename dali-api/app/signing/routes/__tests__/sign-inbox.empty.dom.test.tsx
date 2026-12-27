// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/signing/lib/state.server", () => ({ listOutstandingBindings: vi.fn() }));

import SignInboxPage from "../sign._index";

describe("sign inbox", () => {
  it("pictures an empty inbox with the signed page art", async () => {
    const Stub = createRoutesStub([{ path: "/", Component: SignInboxPage as never, loader: () => ({ outstanding: [] }) }]);
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
    await act(async () => {
      await new Promise((res) => setTimeout(res, 0));
    });
    expect(container.querySelector('[data-empty-state-art="signed-page"]')).not.toBeNull();
    expect(container.textContent).toContain("You're all caught up");
    expect(container.textContent).toContain("Agreements waiting for your signature show up here.");
  });
});
