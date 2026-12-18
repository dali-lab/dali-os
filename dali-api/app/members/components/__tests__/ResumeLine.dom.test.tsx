// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlag: () => true }));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { WorkExperienceCard } from "~/members/components/MemberProfileView";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const fileName =
  "Aleksandra_Wolfeschlegelsteinhausenbergerdorff_Resume_Product_Design_2026_FINAL_v12.pdf";

describe("Resume line", () => {
  it("lets the upload date and actions wrap below a long file name instead of pushing Remove off the card", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () =>
          createElement(
            ToastProvider,
            null,
            createElement(
              DialogProvider,
              null,
              createElement(WorkExperienceCard, {
                memberId: "u1",
                experiences: [],
                canEdit: true,
                isSelf: true,
                resume: {
                  fileName,
                  uploadedAt: "2026-12-13T00:00:00.000Z",
                  sizeBytes: 1,
                },
              }),
            ),
          ),
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(createElement(Stub, { initialEntries: ["/"] })),
    );

    const name = [...container.querySelectorAll("span")]
      .filter((s) => s.textContent === fileName)
      .at(-1)!;
    expect(name.getAttribute("title")).toBe(fileName);
    expect(name.className).toContain("truncate");
    const line = name.parentElement!.parentElement!;
    expect(line.className).toContain("flex-wrap");
    const actions = name.parentElement!.nextElementSibling!;
    expect(actions.className).toContain("flex-wrap");
    expect(actions.textContent).toBe("Uploaded Dec 13ViewReplaceRemove");
  });
});
