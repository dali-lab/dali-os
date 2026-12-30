// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { renderDom } from "~/test-utils/render";
import { ChallengeFormPicker } from "../ChallengeLine";

it("tells same-named challenges apart and adds the one picked", async () => {
  const onAdd = vi.fn();
  renderDom(
    <ChallengeFormPicker
      pickable={[
        bindableForm({ id: "used", name: "API Challenge" }),
        bindableForm({ id: "copy", name: "API Challenge", usedBy: [], questionCount: 2 }),
      ]}
      onAdd={onAdd}
      onCancel={() => {}}
    />,
  );
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Challenge form"]')!.click());
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(options[0].textContent).toContain("Used by Fall 2026 Hiring");
  expect(options[1].textContent).toContain("Not used · 2 questions");
  await act(async () => options[1].click());
  expect(onAdd).toHaveBeenCalledWith("copy");
});
