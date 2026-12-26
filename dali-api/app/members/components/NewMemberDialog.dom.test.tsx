// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";
import { NewMemberDialog } from "./NewMemberDialog";

async function mount() {
  const sent = vi.fn();
  const Stub = createRoutesStub([
    {
      path: "/members",
      Component: () => <NewMemberDialog onClose={() => {}} />,
      action: async ({ request }) => {
        sent(Object.fromEntries(await request.formData()));
        return { error: "Someone already uses that email." };
      },
    },
  ]);
  renderDom(<Stub initialEntries={["/members"]} />);
  await act(async () => {});
  return { sent, dialog: document.querySelector<HTMLElement>("[role=dialog]")! };
}
const field = (dialog: HTMLElement, name: string) => dialog.querySelector<HTMLInputElement>(`input[name=${name}]`)!;

it("asks for everything a member record holds, and requires the name and email", async () => {
  const { dialog } = await mount();
  const inputs = [...dialog.querySelectorAll("input")];
  expect(inputs.map((i) => i.name)).toEqual([
    "firstName", "lastName", "email", "dartmouthEmail", "classYear", "pronouns", "major", "hometown", "linkedinUrl", "personalSite",
  ]);
  expect(inputs.filter((i) => i.required).map((i) => i.name)).toEqual(["firstName", "lastName", "email"]);
  expect(field(dialog, "email").type).toBe("email");
  expect(field(dialog, "classYear").type).toBe("number");
});

it("posts to the members page and shows what it refuses inside the dialog", async () => {
  const { dialog, sent } = await mount();
  typeInto(field(dialog, "firstName"), "Ada");
  typeInto(field(dialog, "lastName"), "Lovelace");
  typeInto(field(dialog, "email"), "ada@example.edu");
  await act(async () => getButton(dialog, "Create").click());
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(sent.mock.lastCall![0]).toMatchObject({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.edu" });
  expect(dialog.textContent).toContain("Someone already uses that email.");
});
