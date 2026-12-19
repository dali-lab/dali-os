import { describe, it, expect } from "vitest";
import { EMOTE_MS } from "../social";
import { DOOR_MS, clampPanAxis, doorOpenAmount, introPanX, occluderShown, overlayVisible, seatWithinReach, withinReach, hitsPerson, emoteLift, personCenter, hintFor, danceFrame, bubbleBottom, BUBBLE_CLEARANCE, shouldDraw, PAUSED_FRAME_MS } from "../scene";
import { INTERACTABLES, INTERACT_RADIUS, SEATS } from "../lab-data";

describe("bubbleBottom", () => {
  it("keeps a bubble and its tail clear above the name tag", () => {
    expect(bubbleBottom(200, null, 1)).toBe(200 - BUBBLE_CLEARANCE);
    expect(BUBBLE_CLEARANCE).toBeGreaterThan(12);
  });

  it("stacks above a gesture bubble when one is showing, scaled with the HUD", () => {
    expect(bubbleBottom(200, 140, 2)).toBe(140 - BUBBLE_CLEARANCE * 2);
    expect(bubbleBottom(200, 260, 1)).toBe(200 - BUBBLE_CLEARANCE);
  });
});

describe("danceFrame", () => {
  const strip = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  it("plays the strip while the dance gesture shows", () => {
    expect(danceFrame(strip, 0, false)).toBe("a");
    expect(danceFrame(strip, 115, false)).toBe("b");
  });

  it("stops once the gesture is over, before it starts, or with reduced motion", () => {
    expect(danceFrame(strip, EMOTE_MS, false)).toBeNull();
    expect(danceFrame(strip, -1, false)).toBeNull();
    expect(danceFrame(strip, 100, true)).toBeNull();
    expect(danceFrame([], 100, false)).toBeNull();
  });
});

describe("hintFor", () => {
  it("tells you the whiteboard shows everyone's boards", () => {
    const whiteboard = INTERACTABLES.find((i) => i.id === "whiteboard")!;
    expect(hintFor({ kind: "interactable", target: whiteboard, dist: 0 })).toBe("Click the whiteboard to see everyone's boards");
    const fridge = INTERACTABLES.find((i) => i.id === "fridge")!;
    expect(hintFor({ kind: "interactable", target: fridge, dist: 0 })).toBe("Click the fridge to open it");
  });
});

describe("personCenter", () => {
  it("puts the ring on the middle of the body, in screen pixels", () => {
    const view = { left: 10, top: 20, s: 0.5, cx: 100, cy: 200 };
    expect(personCenter(300, 600, 200, view)).toEqual({ x: 110, y: 170 });
  });

  it("follows the camera, not the cursor", () => {
    expect(personCenter(300, 600, 200, { left: 0, top: 0, s: 1, cx: 0, cy: 0 })).toEqual({ x: 300, y: 500 });
    expect(personCenter(300, 600, 200, { left: 0, top: 0, s: 1, cx: 50, cy: 100 })).toEqual({ x: 250, y: 400 });
  });
});

describe("introPanX", () => {
  it("centers the opening camera between the player and Tim", () => {
    expect(introPanX(1280, 2429)).toBe(574.5);
    expect(introPanX(1000, 1000)).toBe(0);
  });
});

describe("clampPanAxis", () => {
  const world = 2560;
  const view = 1000;

  it("keeps a pan that stays inside the world", () => {
    expect(clampPanAxis(100, 1280, view, world)).toBe(100);
    expect(clampPanAxis(-100, 1280, view, world)).toBe(-100);
  });

  it("clamps so the view edge stops at the world edge", () => {
    expect(clampPanAxis(-5000, 1280, view, world)).toBe(view / 2 - 1280);
    expect(clampPanAxis(5000, 1280, view, world)).toBe(world - view / 2 - 1280);
  });

  it("cannot pan past the edge the avatar already sits near", () => {
    expect(clampPanAxis(-300, 400, view, world)).toBe(view / 2 - 400);
    expect(clampPanAxis(300, 2400, view, world)).toBe(world - view / 2 - 2400);
  });

  it("returns 0 when the view covers the whole world", () => {
    expect(clampPanAxis(250, 1280, world, world)).toBe(0);
    expect(clampPanAxis(-250, 1280, world + 100, world)).toBe(0);
  });
});

describe("withinReach", () => {
  const npc = { x: 1000, y: 800 };

  it("keeps an NPC reacting while the player stands within interact range", () => {
    expect(withinReach(npc, npc)).toBe(true);
    expect(withinReach({ x: npc.x + INTERACT_RADIUS, y: npc.y }, npc)).toBe(true);
  });

  it("stops once the player walks out of range", () => {
    expect(withinReach({ x: npc.x + INTERACT_RADIUS + 1, y: npc.y }, npc)).toBe(false);
    expect(withinReach({ x: npc.x + 120, y: npc.y + 120 }, npc)).toBe(false);
  });
});

describe("overlayVisible", () => {
  const at = { x: 0, y: 0 };

  it("shows open-state art only once opened", () => {
    expect(overlayVisible({ overlay: at }, false)).toBe(false);
    expect(overlayVisible({ overlay: at }, true)).toBe(true);
  });

  it("shows a door until it is opened", () => {
    expect(overlayVisible({ overlay: at, overlayShows: "closed" }, false)).toBe(true);
    expect(overlayVisible({ overlay: at, overlayShows: "closed" }, true)).toBe(false);
  });

  it("draws nothing for an interactable without art", () => {
    expect(overlayVisible({}, false)).toBe(false);
    expect(overlayVisible({ overlayShows: "closed" }, false)).toBe(false);
  });
});

describe("doorOpenAmount", () => {
  it("is shut with no door state", () => {
    expect(doorOpenAmount(undefined, 1000)).toBe(0);
  });

  it("slides open over DOOR_MS and stays open", () => {
    const door = { opening: true, at: 100 };
    expect(doorOpenAmount(door, 100)).toBe(0);
    expect(doorOpenAmount(door, 100 + DOOR_MS / 2)).toBeCloseTo(0.5);
    expect(doorOpenAmount(door, 100 + DOOR_MS)).toBe(1);
    expect(doorOpenAmount(door, 100 + DOOR_MS * 10)).toBe(1);
  });

  it("slides shut over DOOR_MS and stays shut", () => {
    const door = { opening: false, at: 0 };
    expect(doorOpenAmount(door, 0)).toBe(1);
    expect(doorOpenAmount(door, DOOR_MS / 4)).toBeCloseTo(0.75);
    expect(doorOpenAmount(door, DOOR_MS * 3)).toBe(0);
  });

  it("jumps straight to the end with no animation time", () => {
    expect(doorOpenAmount({ opening: true, at: 50 }, 50, 0)).toBe(1);
    expect(doorOpenAmount({ opening: false, at: 50 }, 50, 0)).toBe(0);
  });
});

describe("occluderShown", () => {
  it("always draws furniture that isn't inside a pod", () => {
    expect(occluderShown({}, null)).toBe(true);
    expect(occluderShown({}, "pod-appa")).toBe(true);
  });

  it("draws a pod's chair only while the player is inside that pod", () => {
    expect(occluderShown({ pod: "pod-appa" }, null)).toBe(false);
    expect(occluderShown({ pod: "pod-appa" }, "pod-momo")).toBe(false);
    expect(occluderShown({ pod: "pod-appa" }, "pod-appa")).toBe(true);
  });
});

describe("seatWithinReach", () => {
  it("picks the closest seat whose walk-up spot is in reach", () => {
    const seat = SEATS.find((s) => s.id === "ottoman-2")!;
    expect(seatWithinReach({ x: seat.at.x + 5, y: seat.at.y })?.id).toBe("ottoman-2");
  });

  it("finds nothing when every seat is out of reach", () => {
    expect(seatWithinReach({ x: 0, y: 0 }, [{ ...SEATS[0], at: { x: INTERACT_RADIUS + 1, y: 0 } }])).toBeNull();
  });

  it("prefers the nearer of two seats", () => {
    const a = { ...SEATS[0], id: "a", at: { x: 50, y: 0 } };
    const b = { ...SEATS[0], id: "b", at: { x: 20, y: 0 } };
    expect(seatWithinReach({ x: 0, y: 0 }, [a, b])?.id).toBe("b");
  });
});

describe("hitsPerson", () => {
  it("covers a person from their feet up to their head", () => {
    expect(hitsPerson(100, 900, 100, 900)).toBe(true);
    expect(hitsPerson(100, 660, 100, 900)).toBe(true);
    expect(hitsPerson(100, 600, 100, 900)).toBe(false);
    expect(hitsPerson(100, 930, 100, 900)).toBe(false);
  });

  it("uses a narrower box when asked", () => {
    expect(hitsPerson(170, 900, 100, 900)).toBe(true);
    expect(hitsPerson(170, 900, 100, 900, 60)).toBe(false);
  });
});

describe("emoteLift", () => {
  it("hops up and settles, then disappears when the emote ends", () => {
    expect(emoteLift(0)).toBe(0);
    expect(emoteLift(160)).toBe(4);
    expect(emoteLift(1000)).toBe(0);
    expect(emoteLift(EMOTE_MS + 1)).toBeNull();
    expect(emoteLift(-1)).toBeNull();
  });

  it("holds still with reduced motion", () => {
    expect(emoteLift(160, true)).toBe(0);
  });
});

describe("shouldDraw", () => {
  it("draws every frame while playing", () => {
    expect(shouldDraw(false, 1000, 999)).toBe(true);
  });

  it("redraws every 100 ms while paused behind a dialogue or board", () => {
    expect(shouldDraw(true, 1000, 1000 - PAUSED_FRAME_MS + 1)).toBe(false);
    expect(shouldDraw(true, 1000, 1000 - PAUSED_FRAME_MS)).toBe(true);
    expect(shouldDraw(true, 0, -Infinity)).toBe(true);
  });
});
