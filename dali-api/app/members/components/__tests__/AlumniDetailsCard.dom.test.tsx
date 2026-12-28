// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { AlumniDetailsCard } from "../AlumniDetailsCard";

const alum = {
  askMeAbout: ["Grad school", "Moving to New York"],
  funFact: "I collect maps",
  outsideOfWork: null,
  labGreeting: null,
} as unknown as ProfileMember;
const openTo: ProfilePageData["openTo"] = {
  coffeeChats: true,
  resumeReviews: false,
  portfolioReviews: true,
  mentoring: false,
  speaking: false,
};

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

async function mount(over: Partial<Parameters<typeof AlumniDetailsCard>[0]> = {}, reply: unknown = null) {
  const sent = vi.fn();
  const Stub = createRoutesStub([
    {
      path: "/",
      action: async ({ request }) => {
        sent(Object.fromEntries(await request.formData()));
        return reply;
      },
      Component: () => <AlumniDetailsCard member={alum} openTo={openTo} canEdit {...over} />,
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={["/"]} />);
  await settle();
  return { container, sent };
}

const rows = (c: HTMLElement) => [...c.querySelectorAll("dl > div")].map((d) => [d.querySelector("dt")!.textContent, d.querySelector("dd")!.textContent]);

it("shows every alumni field, and None yet for a blank one", async () => {
  const { container } = await mount();
  expect(rows(container)).toEqual([
    ["Ask me about", "Grad school, Moving to New York"],
    ["Fun fact", "I collect maps"],
    ["Outside of work", "None yet"],
    ["Lab greeting", "None yet"],
    ["Open to", "Coffee chats, Resume reviews"],
  ]);
});

it("gives a visitor no Edit button", async () => {
  const { container } = await mount({ canEdit: false });
  expect(container.querySelector("button")).toBeNull();
});

it("saves every field at once and goes back to reading", async () => {
  const { container, sent } = await mount();
  click(getButton(container, "Edit"));
  click(getButton(container, "Save"));
  await settle();
  expect(sent).toHaveBeenCalledWith({
    intent: "update-alumni-details",
    askMeAbout: '["Grad school","Moving to New York"]',
    funFact: "I collect maps",
    outsideOfWork: "",
    labGreeting: "",
    coffeeChats: "on",
    resumeReviews: "on",
  });
  expect(container.querySelector("form")).toBeNull();
});

it("keeps what was typed and says why when the save is refused", async () => {
  const { container } = await mount({}, { error: "Keep it under 300 characters." });
  click(getButton(container, "Edit"));
  click(getButton(container, "Save"));
  await settle();
  expect(container.querySelector("form")!.textContent).toContain("Keep it under 300 characters.");
});
