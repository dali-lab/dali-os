// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useNavigate } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("../canvas/CanvasBoard", () => ({
  CanvasBoard: ({ items, onItemsChange }: { items: unknown[]; onItemsChange: (fn: (its: unknown[]) => unknown[]) => void }) => (
    <button type="button" onClick={() => onItemsChange((its) => [...its, { id: `s${its.length + 1}`, type: "sticky", x: 0, y: 0 }])}>
      Stickies: {items.length}
    </button>
  ),
}));

import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { labSafeClientAction } from "~/journeys/lib/lab-save-client";
import type { StudioLab } from "~/journeys/lib/studio-types";
import { LearnerStudioLab } from "../LearnerStudioLab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mentored: StudioLab = {
  kind: "canvas",
  title: "Critique",
  brief: "",
  criteria: [
    { id: "self", label: "Checked it", mode: "self" },
    { id: "m", label: "Mentor", mode: "mentor" },
  ],
  canvas: { items: [], hotspots: [] },
};

let container: HTMLDivElement;
let root: Root;
let online: boolean;
let refuse: string | null;
let sent: string[];
let leave: () => void;
const onComplete = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  online = true;
  refuse = null;
  sent = [];
  onComplete.mockClear();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function Lab({ studio }: { studio: StudioLab }) {
  const navigate = useNavigate();
  const [exited, setExited] = useState(false);
  leave = () => void navigate("/other");
  if (exited) return null;
  return (
    <LearnerStudioLab
      studio={studio}
      moduleId="m1"
      submission={null}
      title="Critique"
      subtitle=""
      isCompleted={false}
      onComplete={onComplete}
      completeLabel="Complete module"
      onExit={() => setExited(true)}
    />
  );
}

async function open(studio = mentored) {
  const Stub = createRoutesStub([
    {
      path: "/lab",
      Component: () => <Lab studio={studio} />,
      action: async ({ request }) =>
        (await labSafeClientAction({
          request: request.clone(),
          serverAction: async () => {
            const form = await request.formData();
            if (!online) throw new TypeError("Failed to fetch");
            const work = form.has("work") ? JSON.parse(String(form.get("work"))) : null;
            sent.push([form.get("intent"), ...(work ? [`${work.items.length} stickies`, form.get("selfChecks")] : [])].join(" "));
            return refuse ? { ok: false, error: refuse } : { ok: true };
          },
        })) as never,
      ErrorBoundary: () => <p>ERROR PAGE</p>,
    },
    { path: "/other", Component: () => <p>OTHER PAGE</p> },
  ]);
  await act(async () =>
    root.render(
      <ToastProvider>
        <DialogProvider>
          <Stub initialEntries={["/lab"]} />
        </DialogProvider>
      </ToastProvider>,
    ),
  );
}

const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent!.startsWith(name))!;
const click = async (name: string) => {
  await act(async () => button(name).click());
  await tick();
};
async function tickSelfCheck() {
  await click("Checklist");
  await act(async () => container.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
}

it("doesn't send older work for review when the latest save was lost, and sends the latest once it's back", async () => {
  await open();
  await click("Stickies");
  await tickSelfCheck();
  await tick(900);
  expect(sent).toEqual(['lab-save 1 stickies {"self":true}']);

  online = false;
  await click("Stickies");
  await click("Submit for review");
  await tick(50);
  expect(sent).toHaveLength(1);
  expect(document.body.textContent).toContain("Your work didn't save. Check your connection and try again.");
  expect(document.body.textContent).not.toContain("ERROR PAGE");
  expect(button("Submit for review")).toBeTruthy();

  online = true;
  await click("Submit for review");
  await tick(50);
  expect(sent.slice(1)).toEqual(['lab-save 2 stickies {"self":true}', "lab-submit"]);
});

it("doesn't submit when the server refuses the work", async () => {
  await open();
  await click("Stickies");
  await tickSelfCheck();
  refuse = "That work couldn't be read.";
  await click("Submit for review");
  await tick(50);
  expect(sent.filter((s) => s === "lab-submit")).toEqual([]);
  expect(document.body.textContent).toContain("That work couldn't be read.");
});

it("keeps trying a lost save until it goes through, saying so once", async () => {
  await open();
  online = false;
  await click("Stickies");
  await tick(900);
  await tick(5100);
  expect(document.body.textContent!.split("Your work didn't save").length - 1).toBeLessThanOrEqual(1);
  online = true;
  await tick(5100);
  expect(sent).toEqual(["lab-save 1 stickies {}"]);
  await tick(20_000);
  expect(sent).toHaveLength(1);
});

it("saves work done just before leaving the page", async () => {
  await open();
  await click("Stickies");
  await act(async () => leave());
  await tick(50);
  expect(container.textContent).toContain("OTHER PAGE");
  expect(sent).toEqual(["lab-save 1 stickies {}"]);
});

it("saves the last edits before finishing a lab nobody reviews, and only then finishes it", async () => {
  await open({ ...mentored, criteria: [{ id: "a", label: "One", mode: "auto", rule: { kind: "item-count", itemType: "sticky", min: 1 } }] });
  await click("Stickies");
  online = false;
  await click("Complete module");
  await tick(50);
  expect(onComplete).not.toHaveBeenCalled();
  online = true;
  await click("Complete module");
  await tick(50);
  expect(sent).toEqual(["lab-save 1 stickies {}"]);
  expect(onComplete).toHaveBeenCalledOnce();
});

it("leaves the board its room on a short screen, so its tools stay on it", async () => {
  await open();
  const main = container.querySelector("main")!;
  expect(main.className).toContain("min-h-0");
  expect(main.className).not.toMatch(/min-h-\[/);
});
