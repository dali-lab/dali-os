// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ProfileRequestCta } from "../ProfileRequestButtons";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

type Props = Parameters<typeof ProfileRequestCta>[0];

async function mount(overrides: Partial<Props>) {
  const props: Props = {
    openTo: { coffeeChats: false, resumeReviews: false },
    firstName: "Ada",
    coffeeChatSent: false,
    resumeReviewSent: false,
    ...overrides,
  };
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(DialogProvider, null, createElement(ProfileRequestCta, props)) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

const buttons = () => Array.from(container.querySelectorAll("button"));
const texts = () => buttons().map((b) => b.textContent?.trim());

describe("ProfileRequestCta", () => {
  it("makes coffee chat the big call to action when only coffee chats are on", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: false } });
    expect(texts()).toEqual(["Coffee chatFind a time with Ada"]);
  });

  it("makes resume review the call to action when only resume reviews are on", async () => {
    await mount({ openTo: { coffeeChats: false, resumeReviews: true } });
    expect(texts()).toEqual(["Resume reviewFind a time with Ada"]);
  });

  it("shows resume review as a small chip above the coffee chat call to action when both are on", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: true } });
    expect(texts()).toEqual(["Resume review", "Coffee chatFind a time with Ada"]);
  });

  it("shows nothing when the person is open to neither", async () => {
    await mount({});
    expect(buttons()).toHaveLength(0);
  });

  it("keeps a sent coffee chat disabled without affecting the resume review button", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: true }, coffeeChatSent: true });
    const [resume, coffee] = buttons();
    expect(coffee.textContent).toContain("Coffee chat invite sent");
    expect(coffee.disabled).toBe(true);
    expect(resume.disabled).toBe(false);
  });
});
