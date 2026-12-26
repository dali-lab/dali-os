import { act } from "react";

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const press = (el: HTMLElement | undefined, name: string) => {
  if (!el) throw new Error(`No filter control "${name}"`);
  return act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
};
const filterButton = () => all("button[aria-haspopup=dialog]").find((b) => /^Filter\d*$/.test(b.textContent ?? ""));

/** The rows of the open picker, as "label" plus its count when it has one. */
export const filterOptions = () => all("[role=option]").map((o) => o.textContent);

/** Opens Filter on one column's picker. */
export async function openFilter(column: string) {
  const button = filterButton();
  if (button?.getAttribute("aria-expanded") === "true") await press(button, "Filter");
  await press(filterButton(), "Filter");
  await press(all("[data-column]").find((m) => m.textContent?.replace(/\d+$/, "") === column), column);
}

export async function pickFilter(column: string, option: string) {
  await openFilter(column);
  await press(
    all("[role=option]").find((o) => o.textContent === option || o.textContent?.replace(/\d+$/, "") === option || o.querySelector(".truncate")?.textContent === option),
    `${column}: ${option}`,
  );
  await press(filterButton(), "Filter");
}

/** Every filter in the menu. */
export async function filterColumns() {
  await press(filterButton(), "Filter");
  const names = all("[data-column]").map((m) => m.textContent?.replace(/\d+$/, ""));
  await press(filterButton(), "Filter");
  return names;
}

/** What is applied, as { Status: "Open" }. */
export const appliedFilters = () =>
  Object.fromEntries(
    all("[data-slot=filter-bar] button[aria-label$='. Edit']").map((b) => {
      const [, column, value] = b.getAttribute("aria-label")!.match(/^(.*?): (.*)\. Edit$/)!;
      return [column, value];
    }),
  );

export const removeFilter = (column: string) =>
  press(all(`button[aria-label="Remove ${column} filter"]`)[0], `Remove ${column}`);

export const clearFilters = () =>
  press(
    all("[data-slot=filter-bar] button").find((b) => b.textContent === "Clear"),
    "Clear",
  );

const countGroup = (label: string) => all(`[role=group][aria-label="${label}"]`)[0];

/** The chips of a `StatusCounts` row, as "label" plus its count. */
export const statusCounts = (label = "Status") => [...(countGroup(label)?.querySelectorAll("button") ?? [])].map((b) => b.textContent);

export const pickCount = (label: string, option: string) =>
  press([...(countGroup(label)?.querySelectorAll("button") ?? [])].find((b) => b.textContent?.replace(/\d+$/, "") === option), `${label}: ${option}`);
