// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { AddGoogleMeetButton } from "../AddGoogleMeetButton";
import { TrackEventButton } from "../TrackEventButton";

it.each([
  ["Add Google Meet", <AddGoogleMeetButton key="meet" actionPath="/" target={{ eventId: "e", linkId: "l", calendarId: "c" } as never} />],
  ["Track in DALI OS", <TrackEventButton key="track" trackable={{ eventId: "e", linkId: "l", calendarId: "c", actionPath: "/" } as never} />],
])("%s keeps its words while it works", async (words, row) => {
  const Stub = createRoutesStub([{ path: "/", Component: () => row, action: () => new Promise(() => {}) }]);
  const { container } = renderDom(<Stub />);
  const button = container.querySelector("button")!;
  await act(async () => button.click());
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.textContent).toContain(words);
});
