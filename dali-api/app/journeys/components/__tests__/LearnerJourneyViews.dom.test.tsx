// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/journeys/lib/journeys.server", () => ({}));
vi.mock("~/journeys/lib/progress-action.server", () => ({}));
vi.mock("~/journeys/lib/lab-site.server", () => ({}));
vi.mock("~/journeys/lib/studio.server", () => ({}));
vi.mock("~/journeys/components/graph/JourneyGraph", () => ({ JourneyGraph: () => null }));
vi.mock("~/journeys/components/LessonView", () => ({
  LessonView: ({ backHref }: { backHref: string }) => createElement("a", { href: backHref }, "Lesson back"),
}));

import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { JourneyMapView, type JourneyMapData, type LearnerJourneyLinks } from "../JourneyMapView";
import { JourneyModuleView } from "../JourneyModuleView";
import JourneyMapRoute from "~/journeys/routes/journeys.$domain.$journeyId";
import ModuleRoute from "~/journeys/routes/journeys.$domain.$journeyId.$moduleId";
import { mod } from "~/journeys/lib/__tests__/fixtures";
import type { Journey } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const journey: Journey = { id: "j1", title: "Course journey", description: "", modules: [mod("a"), mod("b", ["a"])] };
const mapData = (over: Partial<JourneyMapData> = {}): JourneyMapData => ({
  journey,
  role: null,
  creator: null,
  completed: [],
  preview: false,
  updateAvailable: false,
  ...over,
});
const moduleData = { journey, module: journey.modules[0], started: true, completed: [], submission: null, labSite: null, preview: false };

const PORTAL: LearnerJourneyLinks = {
  base: "/portal/education/off1/journey",
  edit: null,
};

let container: HTMLDivElement;
let root: Root;

async function mount(element: () => React.ReactElement, entry = "/?layout=list") {
  const Stub = createRoutesStub([{ path: "/", Component: element, action: () => ({ ok: true }) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: [entry] }))),
    ),
  );
  await act(async () => {});
}

const hrefs = () => Array.from(document.body.querySelectorAll("a")).map((a) => a.getAttribute("href"));

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("journey map links", () => {
  it("credits the creator in markup the browser keeps as sent", async () => {
    await mount(() => (
      <JourneyMapView data={mapData({ creator: { name: "Ada Park", photoUrl: null } })} links={PORTAL} />
    ));
    expect(document.body.textContent).toContain("Created by Ada Park");
    expect(document.body.querySelector("p div")).toBeNull();
  });

  it("keeps every link inside the portal", async () => {
    await mount(() => <JourneyMapView data={mapData()} links={PORTAL} />);
    expect(hrefs()).toContain("/portal/education/off1/journey/a");
    expect(hrefs().every((h) => h?.startsWith("/portal/education/off1"))).toBe(true);
  });

  it("hides the edit and access buttons without an edit link, even for a collaborator", async () => {
    await mount(() => <JourneyMapView data={mapData({ role: "editor" })} links={PORTAL} />);
    expect(document.body.textContent).not.toContain("Edit journey");
  });

  it("keeps the member route's links under /journeys", async () => {
    const loaderData = { domain: { slug: "web", name: "Web" }, ...mapData({ role: "owner" }) };
    await mount(() => <JourneyMapRoute {...({ loaderData } as unknown as Parameters<typeof JourneyMapRoute>[0])} />);
    expect(hrefs()).toContain("/journeys/web/j1/a");
    expect(hrefs()).toContain("/journeys/web/j1/edit");
  });
});

describe("journey module links", () => {
  it("points back to the portal journey", async () => {
    await mount(() => <JourneyModuleView data={moduleData} links={{ base: PORTAL.base, edit: null }} />, "/");
    expect(hrefs()).toContain("/portal/education/off1/journey");
    expect(hrefs().some((h) => h?.startsWith("/journeys"))).toBe(false);
  });

  it("keeps the member route pointing at the member journey", async () => {
    const loaderData = { domain: { slug: "web", name: "Web" }, ...moduleData };
    await mount(() => <ModuleRoute {...({ loaderData } as unknown as Parameters<typeof ModuleRoute>[0])} />, "/");
    expect(hrefs()).toContain("/journeys/web/j1");
  });

  it("does not call a journey with no modules complete", async () => {
    await mount(() => <JourneyMapView data={mapData({ journey: { ...journey, modules: [] }, preview: true })} links={PORTAL} />);
    expect(document.body.textContent).toContain("No modules yet");
    expect(document.body.textContent).not.toContain("Journey complete");
  });
});
