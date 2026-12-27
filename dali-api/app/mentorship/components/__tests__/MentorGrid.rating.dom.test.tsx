// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub, useLoaderData } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { MentorGrid } from "../MentorGrid";
import type { GridMentorGroup } from "../../lib/mentor-grid.server";

const saved = { n1: null as string | null, n2: null as string | null };
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

beforeEach(() => {
  Object.assign(saved, { n1: null, n2: null });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    saved[url.split("/").pop() as "n1"] = JSON.parse(String(init.body)).vibe;
    return { ok: true };
  }));
});

const group = (): GridMentorGroup => ({
  mentor: { id: "m1", firstName: "Mo", lastName: "", photoUrl: null },
  rows: [
    {
      key: "a", pairId: "pa", manual: false, mentee: { id: "a", firstName: "Ada", lastName: "", photoUrl: null }, menteeId: "a",
      projectId: "p1", domainId: "dev", projectName: "Proj", domainCode: "DEV",
      cells: (["n1", "n2"] as const).map((id, i) => ({
        week: i + 1, weekOfIso: "2026-10-05T00:00:00Z", state: "submitted", noteId: id, vibe: saved[id], due: true, canCreate: false,
      })),
    },
  ],
}) as GridMentorGroup;

async function mount() {
  const Stub = createRoutesStub([
    {
      path: "/",
      loader: () => group(),
      Component: () => (
        <MentorGrid group={useLoaderData() as GridMentorGroup} weeks={[1, 2]} currentWeek={null} termId="t1" highlightMissing={false} />
      ),
    },
    {
      path: "/mentorship/notes/:id",
      loader: ({ params }) => ({
        id: params.id, vibe: saved[params.id as "n1"], canEdit: true, pageId: "p1", collabToken: null, userName: "Mo", contentJson: null,
        mentor: { id: "m1", firstName: "Mo", lastName: "" }, mentee: { id: "a", firstName: "Ada", lastName: "" },
        weekOfIso: "2026-10-05", weekNumber: 1, projectName: "Proj", termCode: "26F", domainDisplay: "Dev",
      }),
    },
  ]);
  const { container } = renderDom(<Stub />);
  await settle();
  return container;
}
const open = async (c: HTMLElement, id: string) => {
  click(c.querySelector(`a[href="/mentorship/notes/${id}"]`)!);
  await settle();
};
const close = async () => {
  click(document.querySelector('[role=dialog] [aria-label="Close"]')!);
  await settle();
};
const pressed = () => [...document.querySelectorAll("[role=dialog] [aria-pressed=true]")].map((b) => b.textContent?.trim());

it("names the new rating on the week's circle once the note closes", async () => {
  const c = await mount();
  await open(c, "n1");
  click(getButton(document, "Excellent"));
  await settle();
  await close();
  expect(c.querySelector('a[href="/mentorship/notes/n1"]')!.getAttribute("aria-label")).toContain("week 1, Excellent");
});

it("shows a note's own rating when it is opened again or after another note", async () => {
  const c = await mount();
  await open(c, "n1");
  click(getButton(document, "Excellent"));
  await settle();
  await close();
  await open(c, "n2");
  expect(pressed()).toEqual([]);
  await close();
  await open(c, "n1");
  expect(pressed()).toEqual(["Excellent"]);
});

it("still shows the rating when the same note is opened again straight away", async () => {
  const c = await mount();
  await open(c, "n1");
  click(getButton(document, "Excellent"));
  await settle();
  await close();
  await open(c, "n1");
  expect(pressed()).toEqual(["Excellent"]);
});
