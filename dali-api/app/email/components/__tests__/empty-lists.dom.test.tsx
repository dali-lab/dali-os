// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom, typeInto } from "~/test-utils/render";
import type { EmailPageData } from "~/email/lib/email.server";
import { AccountsModal } from "../AccountsModal";
import { ApplicantLinkSection } from "../ApplicantLinkSection";

afterEach(() => vi.unstubAllGlobals());

function mount(element: React.ReactElement) {
  const Stub = createRoutesStub([{ path: "/", Component: () => element }]);
  return renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub />
      </DialogProvider>
    </ToastProvider>,
  );
}

it("says when no applicant matches the search", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ users: [] }))));
  const { container } = mount(<ApplicantLinkSection accountId="a1" threadId="t1" link={null} />);
  const input = container.querySelector("input")!;
  await act(async () => input.focus());
  await act(async () => typeInto(input, "zzz"));
  expect(document.body.textContent).not.toContain("No one matches");
  await act(async () => void (await new Promise((r) => setTimeout(r, 250))));
  expect(document.body.textContent).toContain("No one matches");
});

describe("AccountsModal", () => {
  it("says when a subscribed category has no inboxes", () => {
    const data = {
      accounts: [],
      categories: [{ id: "c1", name: "Hiring", description: null, subscribed: true, inboxes: [] }],
    } as unknown as EmailPageData;
    mount(<AccountsModal data={data} onClose={() => {}} onConnectPersonal={() => {}} />);
    expect(document.body.textContent).toContain("No inboxes in this category yet.");
  });
});
