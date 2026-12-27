// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { EventPanel } from "~/members/components/EventPanel";
import type { CommunityEvent } from "~/members/lib/community.server";
import { mountPage } from "~/booking/components/__tests__/harness";

const event = {
  id: "e1",
  source: "dali",
  title: "Demo night",
  description: null,
  startsAt: "2026-12-20T23:00:00.000Z",
  endsAt: "2026-12-21T00:00:00.000Z",
  online: false,
  meetingUrl: null,
  placeName: null,
  address: null,
  location: "Hanover",
  lat: null,
  lng: null,
  audience: null,
  notifyNearby: false,
  host: null,
  hostName: null,
  goingCount: 0,
  knownGoingCount: 0,
  viewerGoing: false,
  attendees: [],
  canManage: false,
} as unknown as CommunityEvent;

const mount = (onClose: () => void) => mountPage(<EventPanel event={event} tz="America/New_York" onClose={onClose} onEdit={() => {}} />);
const esc = (target: EventTarget = document) =>
  act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

describe("EventPanel Escape", () => {
  it("closes the card", async () => {
    const onClose = vi.fn();
    await mount(onClose);
    await esc();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape pressed in a field", async () => {
    const onClose = vi.fn();
    await mount(onClose);
    const input = document.body.appendChild(document.createElement("input"));
    await esc(input);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores Escape pressed inside a floating layer", async () => {
    const onClose = vi.fn();
    await mount(onClose);
    const layer = document.body.appendChild(document.createElement("div"));
    layer.setAttribute("data-floating-ui-portal", "");
    const inner = layer.appendChild(document.createElement("button"));
    await esc(inner);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores Escape while a dialog is open over it", async () => {
    const onClose = vi.fn();
    await mount(onClose);
    document.body.setAttribute("data-modal-open", "1");
    await esc();
    document.body.removeAttribute("data-modal-open");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("EventPanel guest list", () => {
  it.each([
    [{ goingCount: 0, viewerGoing: false }, "No one has said they're going yet."],
    [{ goingCount: 1, viewerGoing: true }, "Just you so far."],
  ])("says who is going when the list is empty", async (over, said) => {
    await mountPage(<EventPanel event={{ ...event, ...over }} tz="America/New_York" onClose={() => {}} onEdit={() => {}} />);
    expect(document.body.textContent).toContain(said);
  });
});
