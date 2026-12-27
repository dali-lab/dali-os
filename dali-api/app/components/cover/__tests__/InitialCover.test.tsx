import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it } from "vitest";
import { HubCard } from "~/components/resources/HubCard";
import { ProjectCoverImage } from "~/projects/components/ProjectCoverImage";
import { InitialCover } from "../InitialCover";

const hub = (cover: string | null) =>
  renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element: <HubCard cover={cover} title="design" href="/resources/design" /> }])} />);
const look = (html: string) => html.match(/bg-gradient-to-br[^"]*".*?>(<span[^>]*>[^<]*<\/span>)/)!.slice(0, 2);

it("gives a hub without a cover the cover a project without one has", () => {
  const project = renderToStaticMarkup(<ProjectCoverImage name="design" imageUrl={null} />);
  expect(look(hub(null))[1]).toBe(look(project)[1]);
  expect(look(hub(null))[1]).toContain(">D<");
});

it("keeps a hub's own cover", () => {
  const html = hub("https://example.edu/cover.png");
  expect(html).toContain("https://example.edu/cover.png");
  expect(html).not.toContain("initial-cover");
});

it("has a mark for a name that is still blank", () => {
  expect(renderToStaticMarkup(<InitialCover name=" " />)).toContain(">?<");
});
