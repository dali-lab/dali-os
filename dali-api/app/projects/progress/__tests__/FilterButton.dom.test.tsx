// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { boardData, byLabel, cleanup, click, render } from "./harness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

const filterButton = () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim().startsWith("Filter")) ?? null;
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option], [role=menuitemcheckbox]")];

describe("Owner filter", () => {
  it("shows each member's photo, or initials when they have none", async () => {
    await render({
      data: {
        ...boardData(),
        members: [
          { id: "u1", name: "Ada Lovelace", photoUrl: "https://img.example/ada.png" },
          { id: "u2", name: "Grace Hopper", photoUrl: null },
        ],
      },
    });
    await click(filterButton());
    await click(byLabel("Owner"));
    const [ada, grace] = options();
    expect(ada!.textContent).toContain("Ada Lovelace");
    expect(ada!.querySelector("img")?.getAttribute("src")).toBe("https://img.example/ada.png");
    expect(grace!.textContent).toContain("Grace Hopper");
    expect(grace!.querySelector("img")).toBeNull();
    expect(grace!.textContent).toContain("GH");
  });
});
