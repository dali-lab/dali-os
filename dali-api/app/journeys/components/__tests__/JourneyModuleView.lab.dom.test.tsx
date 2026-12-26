// @vitest-environment jsdom
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useLoaderData } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

type Finish = { onComplete: () => void; completeLabel: string };
vi.mock("~/journeys/components/lab/LabIDE", () => ({
  LabIDE: ({ onComplete, completeLabel }: Finish) => (
    <button type="button" data-lab onClick={onComplete}>
      {completeLabel}
    </button>
  ),
}));
vi.mock("~/journeys/components/quiz/QuizView", () => ({
  QuizView: ({ onContinue, continueLabel }: { onContinue: () => void; continueLabel: string }) => (
    <button type="button" data-quiz onClick={onContinue}>
      {continueLabel}
    </button>
  ),
}));
vi.mock("~/journeys/components/LessonView", () => ({ LessonView: () => <p>Lesson</p> }));

import { ToastProvider } from "~/components/ui/toast";
import { JourneyModuleView, type JourneyModuleData } from "../JourneyModuleView";
import { mod } from "~/journeys/lib/__tests__/fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const both = mod("a", [], {
  lab: { title: "Lab", intro: "", files: {}, steps: [] },
  quiz: { title: "Quiz", intro: "", passingScore: 70, questions: [] },
});
const previewData = (): JourneyModuleData => ({
  journey: { id: "j1", title: "J", description: "", modules: [both] },
  module: both,
  started: true,
  completed: [],
  submission: null,
  labSite: null,
  preview: true,
});
const links = { base: "/preview", edit: "/edit" };

let container: HTMLDivElement;
let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("finishes a previewed module that has both a quiz and a lab", async () => {
  const Stub = createRoutesStub([
    { path: "/", loader: previewData, HydrateFallback: () => null, Component: () => <JourneyModuleView data={useLoaderData()} links={links} /> },
  ]);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () =>
    root.render(
      <ToastProvider>
        <Stub initialEntries={["/?view=quiz"]} />
      </ToastProvider>,
    ),
  );
  const find = async (selector: string) => {
    await vi.waitFor(() => act(async () => expect(document.querySelector(selector)).not.toBeNull()));
    return document.querySelector<HTMLButtonElement>(selector)!;
  };
  const quiz = await find("[data-quiz]");
  expect(quiz.textContent).toBe("Continue to lab");
  await act(async () => quiz.click());
  const lab = await find("[data-lab]");
  expect(lab.textContent).toBe("Complete module");
  await act(async () => lab.click());
  expect(await find("[role=dialog]")).toBeTruthy();
});

it("opens a lab from its URL without a hydration error", async () => {
  const data = previewData();
  const Stub = createRoutesStub([{ path: "/", Component: () => <JourneyModuleView data={data} links={links} /> }]);
  const app = (
    <ToastProvider>
      <Stub initialEntries={["/?view=lab"]} />
    </ToastProvider>
  );
  container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(app);
  const onRecoverableError = vi.fn();
  await act(async () => {
    root = hydrateRoot(container, app, { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(document.querySelector("[data-lab]")).not.toBeNull();
});
