// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ID_CARD_PRESSABLE } from "../ProfileIdCard";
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
  it("shows one button per request the person is open to, with no tagline", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: false } });
    expect(texts()).toEqual(["Coffee chat"]);
    act(() => root.unmount());
    container.remove();
    await mount({ openTo: { coffeeChats: false, resumeReviews: true } });
    expect(texts()).toEqual(["Resume review"]);
  });

  it("leads with a solid coffee chat and makes resume review the quieter second ask", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: true } });
    expect(texts()).toEqual(["Coffee chat", "Resume review"]);
    const [coffee, resume] = buttons();
    expect(coffee.className).toContain("bg-os-id-cta");
    expect(resume.className).not.toContain("bg-os-id-cta");
    expect(resume.className).toContain("bg-os-id-chip/80");
  });

  it("keeps a lone resume review solid", async () => {
    await mount({ openTo: { coffeeChats: false, resumeReviews: true } });
    expect(buttons()[0].className).toContain("bg-os-id-cta");
  });

  it("presses in and shows a focus ring like the card's Edit button", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: false } });
    expect(buttons()[0].className).toContain(ID_CARD_PRESSABLE);
  });

  it("shows nothing when the person is open to neither", async () => {
    await mount({});
    expect(buttons()).toHaveLength(0);
  });

  it("keeps a sent coffee chat disabled without affecting the resume review button", async () => {
    await mount({ openTo: { coffeeChats: true, resumeReviews: true }, coffeeChatSent: true });
    const [coffee, resume] = buttons();
    expect(coffee.textContent).toContain("Coffee chat invite sent");
    expect(coffee.disabled).toBe(true);
    expect(resume.disabled).toBe(false);
  });
});
