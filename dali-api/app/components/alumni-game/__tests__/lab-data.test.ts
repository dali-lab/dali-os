import { describe, it, expect } from "vitest";
import {
  WORLD,
  SPAWN,
  INTERACT_RADIUS,
  INTERACTABLES,
  SEATS,
  NPCS,
  OCCLUDERS,
  isBlocked,
  nearestHotspot,
  hotspotAtPoint,
} from "../lab-data";
import { isAvatarConfig } from "../pixel-avatar";

describe("map data", () => {
  it("keeps every hotspot inside the world", () => {
    const points = [
      ...INTERACTABLES.map((i) => i.at),
      ...NPCS.map((n) => n.at),
      SPAWN,
    ];
    for (const p of points) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(WORLD.width);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(WORLD.height);
    }
  });

  it("has unique interactable ids", () => {
    const list = INTERACTABLES.map((i) => i.id);
    expect(new Set(list).size).toBe(list.length);
  });

  it("places Lorie on the left shadow and Tim on the right", () => {
    const lorie = NPCS.find((n) => n.id === "lorie")!;
    const tim = NPCS.find((n) => n.id === "tim")!;
    expect(lorie.at.x).toBeLessThan(WORLD.width / 2);
    expect(tim.at.x).toBeGreaterThan(WORLD.width / 2);
  });
});

describe("seats", () => {
  it("have unique ids and a walk-up point the player can get near", () => {
    expect(new Set(SEATS.map((s) => s.id)).size).toBe(SEATS.length);
    for (const seat of SEATS) {
      const near = [-100, 0, 100].some((dx) =>
        [-100, 0, 100].some((dy) => !isBlocked(seat.at.x + dx, seat.at.y + dy)),
      );
      expect(near, seat.id).toBe(true);
    }
  });

  it("are offered to the keyboard when standing at them", () => {
    const seat = SEATS.find((s) => s.id === "beanbag")!;
    expect(nearestHotspot(seat.at.x, seat.at.y)?.target.id).toBe("beanbag");
  });

  it("sits you on the beanbag facing out into the room", () => {
    expect(SEATS.find((s) => s.id === "beanbag")!.facing).toBe("down");
  });
});

describe("isBlocked", () => {
  it("lets the avatar spawn and walk the open floor", () => {
    expect(isBlocked(SPAWN.x, SPAWN.y)).toBe(false);
    expect(isBlocked(1800, 900)).toBe(false);
  });

  it("blocks walking through Tim and Lorie", () => {
    for (const npc of NPCS) {
      expect(isBlocked(npc.at.x, npc.at.y)).toBe(true);
      expect(isBlocked(npc.at.x - 50, npc.at.y - 20)).toBe(true);
    }
  });

  it("blocks walls, furniture and out-of-bounds", () => {
    expect(isBlocked(-10, 700)).toBe(true);
    expect(isBlocked(1280, 100)).toBe(true); // back wall
    expect(isBlocked(750, 450)).toBe(true); // teal couch
    expect(isBlocked(2100, 500)).toBe(true); // work table
    expect(isBlocked(875, 1500)).toBe(true); // pod APPA
  });

  it("keeps a walkable approach within reach of every hotspot", () => {
    const reachable = (x: number, y: number) => {
      for (let dy = -INTERACT_RADIUS; dy <= INTERACT_RADIUS; dy += 10) {
        for (let dx = -INTERACT_RADIUS; dx <= INTERACT_RADIUS; dx += 10) {
          if (Math.hypot(dx, dy) > INTERACT_RADIUS) continue;
          if (!isBlocked(x + dx, y + dy)) return true;
        }
      }
      return false;
    };
    for (const spot of [
      ...INTERACTABLES.map((i) => ({ id: i.id, ...i.at })),
      ...NPCS.map((n) => ({ id: n.id, ...n.at })),
    ]) {
      expect(reachable(spot.x, spot.y), `${spot.id} unreachable`).toBe(true);
    }
  });
});

describe("hotspotAtPoint", () => {
  it("hits an interactable anywhere on its art, not just the walk-up point", () => {
    const pizza = INTERACTABLES.find((i) => i.id === "pizza")!;
    const centerX = pizza.rect.x + pizza.rect.w / 2;
    const centerY = pizza.rect.y + pizza.rect.h / 2;
    const spot = hotspotAtPoint(centerX, centerY);
    expect(spot?.kind).toBe("interactable");
    expect(spot && spot.kind === "interactable" ? spot.target.id : null).toBe("pizza");
  });

  it("hits an NPC on the body and on the quest marker above the head", () => {
    const tim = NPCS.find((n) => n.id === "tim")!;
    expect(hotspotAtPoint(tim.at.x, tim.at.y - tim.height / 2)?.kind).toBe("npc");
    expect(hotspotAtPoint(tim.at.x, tim.at.y - tim.height - 60)?.kind).toBe("npc");
  });

  it("misses open floor", () => {
    expect(hotspotAtPoint(1400, 1150)).toBeNull();
  });

  it("finds Jules where they stand", () => {
    const jules = NPCS.find((n) => n.id === "jules")!;
    expect(hotspotAtPoint(jules.at.x, jules.at.y - 80)).toMatchObject({ kind: "npc", target: { id: "jules" } });
  });

  it("makes the whiteboard open everyone's boards", () => {
    expect(hotspotAtPoint(560, 800)).toMatchObject({ kind: "interactable", target: { id: "whiteboard", opens: "boards" } });
  });

  it("builds Jules from avatar parts", () => {
    expect(isAvatarConfig(NPCS.find((n) => n.id === "jules")!.avatar)).toBe(true);
  });

  it("treats every seat as a hotspot", () => {
    for (const seat of SEATS) {
      const { x, y, w, h } = seat.rect;
      const spot = hotspotAtPoint(x + w / 2, y + h / 2);
      expect(spot?.target.id).toBe(seat.id);
      expect(spot?.kind).toBe(seat.id.startsWith("ottoman-") ? "interactable" : "seat");
    }
  });
});

describe("nearestHotspot", () => {
  it("finds Tim when standing next to him", () => {
    const tim = NPCS.find((n) => n.id === "tim")!;
    const spot = nearestHotspot(tim.at.x - 80, tim.at.y);
    expect(spot?.kind).toBe("npc");
    expect(spot && spot.kind === "npc" ? spot.target.id : null).toBe("tim");
  });

  it("returns nothing on open floor away from everything", () => {
    expect(nearestHotspot(1800, 950)).toBeNull();
  });

  it("prefers the closest of overlapping hotspots", () => {
    const fridge = INTERACTABLES.find((i) => i.id === "fridge")!;
    const spot = nearestHotspot(fridge.at.x + 5, fridge.at.y + 5);
    expect(spot && spot.kind === "interactable" ? spot.target.id : null).toBe("fridge");
  });
});

describe("layout", () => {
  it("spawns the avatar on open floor away from every hotspot", () => {
    expect(isBlocked(SPAWN.x, SPAWN.y)).toBe(false);
    expect(nearestHotspot(SPAWN.x, SPAWN.y)).toBeNull();
  });

  it("stands Tim and Lorie on open floor the avatar can walk up to", () => {
    for (const npc of NPCS) {
      const approach = [
        [-100, 0],
        [100, 0],
        [0, 60],
      ].some(([dx, dy]) => !isBlocked(npc.at.x + dx, npc.at.y + dy));
      expect(approach, npc.id).toBe(true);
    }
  });

  it("puts every seat's walk-up point on open floor", () => {
    for (const seat of SEATS) expect(isBlocked(seat.at.x, seat.at.y), seat.id).toBe(false);
  });

  it("puts every interactable's walk-up point on open floor within reach of its art", () => {
    for (const it of INTERACTABLES) {
      expect(isBlocked(it.at.x, it.at.y), it.id).toBe(false);
      const nx = Math.min(Math.max(it.at.x, it.rect.x), it.rect.x + it.rect.w);
      const ny = Math.min(Math.max(it.at.y, it.rect.y), it.rect.y + it.rect.h);
      expect(Math.hypot(it.at.x - nx, it.at.y - ny), it.id).toBeLessThanOrEqual(INTERACT_RADIUS);
    }
  });

  it("matches the size of the lab art", async () => {
    const { readFileSync } = await import("node:fs");
    const png = readFileSync(new URL("../../../assets/alumni-lab/lab-base.png", import.meta.url));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([WORLD.width, WORLD.height]);
  });
});

describe("Tim's spot", () => {
  it("stands left of the potted tree, clear of it and below the work table", () => {
    const tim = NPCS.find((n) => n.id === "tim")!;
    expect(isBlocked(tim.at.x + 80, tim.at.y + 30)).toBe(false);
    expect(isBlocked(2300, 1050)).toBe(true);
    expect(tim.at.x).toBeLessThan(2235);
    expect(tim.at.y - tim.height).toBeGreaterThan(850);
  });
});

describe("occluders", () => {
  it("ships a cut-out image for every occluder", async () => {
    const { existsSync } = await import("node:fs");
    for (const o of OCCLUDERS) {
      expect(existsSync(new URL(`../../../assets/alumni-lab/occluders/occluder-${o.id}.png`, import.meta.url)), o.id).toBe(true);
    }
  });

  it("draws each armchair's front edge over whoever sits in it", () => {
    for (const [seatId, occluderId] of [
      ["armchair-red-1", "armchair-1"],
      ["armchair-red-2", "armchair-2"],
    ]) {
      const seat = SEATS.find((s) => s.id === seatId)!;
      const occluder = OCCLUDERS.find((o) => o.id === occluderId)!;
      expect(seat.sit.y).toBeLessThan(occluder.baseY);
    }
  });

  it("draws the whiteboard over someone standing on the open floor behind it", () => {
    const board = OCCLUDERS.find((o) => o.id === "whiteboard")!;
    expect(isBlocked(560, 820)).toBe(false);
    expect(820).toBeLessThan(board.baseY);
  });

  it("sits inside the world", () => {
    for (const o of OCCLUDERS) {
      expect(o.x).toBeGreaterThanOrEqual(0);
      expect(o.y).toBeGreaterThanOrEqual(0);
      expect(o.baseY).toBeLessThanOrEqual(WORLD.height);
    }
  });
});

describe("pod doors", () => {
  it.each(["pod-appa", "pod-momo"])("%s starts closed over its pod and ships its art", async (id) => {
    const { readFileSync } = await import("node:fs");
    const pod = INTERACTABLES.find((i) => i.id === id)!;
    expect(pod.overlayShows).toBe("closed");
    const png = readFileSync(new URL(`../../../assets/alumni-lab/${id}-door.png`, import.meta.url));
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(pod.overlay!.x).toBeGreaterThanOrEqual(pod.rect.x);
    expect(pod.overlay!.y).toBeGreaterThanOrEqual(pod.rect.y);
    expect(pod.overlay!.x + w).toBeLessThanOrEqual(pod.rect.x + pod.rect.w);
    expect(pod.overlay!.y + h).toBeLessThanOrEqual(pod.rect.y + pod.rect.h);
  });
});

describe("pod rooms", () => {
  it.each(["pod-appa", "pod-momo"])("%s seats the player inside its door and returns them to the walk-up point", (id) => {
    const pod = INTERACTABLES.find((i) => i.id === id)!;
    const inside = pod.inside!;
    expect(inside.x).toBeGreaterThan(pod.overlay!.x);
    expect(inside.y).toBeGreaterThan(pod.overlay!.y);
    expect(inside.x).toBeLessThan(pod.rect.x + pod.rect.w);
    expect(inside.y).toBeLessThan(pod.rect.y + pod.rect.h);
    expect(isBlocked(pod.at.x, pod.at.y)).toBe(false);
  });

  it("only pods have rooms to enter", () => {
    expect(INTERACTABLES.filter((i) => i.inside).map((i) => i.id)).toEqual(["pod-appa", "pod-momo"]);
  });
});

describe("pizza box", () => {
  it("opens to the pizza art over the closed box", () => {
    const pizza = INTERACTABLES.find((i) => i.id === "pizza")!;
    expect(pizza.overlay).toBeDefined();
    expect(pizza.overlayShows ?? "open").toBe("open");
    expect(pizza.overlay!.x).toBeLessThanOrEqual(pizza.rect.x);
    expect(pizza.overlay!.y).toBeLessThanOrEqual(pizza.rect.y);
  });
});

describe("table edges", () => {
  it.each([
    ["work table", 1805, 2255, 600, 25, 50],
    ["long table", 775, 1625, 800, 50, 50],
  ])("keeps a body off the %s's sides", (_name, left, right, y, padLeft, padRight) => {
    expect(isBlocked(left - padLeft + 1, y)).toBe(true);
    expect(isBlocked(right + padRight - 1, y)).toBe(true);
  });
});

describe("pod chairs", () => {
  it.each([
    ["pod-appa", "pod-appa-chair"],
    ["pod-momo", "pod-momo-chair"],
  ])("%s seats the player behind its chair back", (podId, occluderId) => {
    const pod = INTERACTABLES.find((i) => i.id === podId)!;
    const chair = OCCLUDERS.find((o) => o.id === occluderId)!;
    expect(chair.pod).toBe(podId);
    expect(pod.inside!.y).toBeLessThan(chair.baseY);
    expect(pod.inside!.x).toBeGreaterThan(chair.x);
    expect(pod.inside!.x).toBeLessThan(chair.x + 126);
  });
});

describe("between the red armchairs", () => {
  it("is open floor, including behind the lower armchair's backrest", () => {
    for (const x of [510, 560, 610]) expect(isBlocked(x, 1210), String(x)).toBe(false);
  });

  it("still keeps feet off both armchairs", () => {
    expect(isBlocked(560, 1100)).toBe(true);
    expect(isBlocked(560, 1340)).toBe(true);
  });
});

describe("clicking between the red armchairs", () => {
  it("walks there instead of sitting down", () => {
    expect(hotspotAtPoint(530, 1210)).toBeNull();
  });
});

describe("beside the red armchairs", () => {
  it("keeps a body's width off their backrests", () => {
    for (const y of [1100, 1300, 1400]) expect(isBlocked(680, y), String(y)).toBe(true);
  });

  it("leaves the walkway beside them open", () => {
    expect(isBlocked(700, 1200)).toBe(false);
    expect(isBlocked(720, 1300)).toBe(false);
  });
});

describe("green chairs at the long table", () => {
  it.each([1, 2, 3, 4])("chair %i's backrest covers whoever sits in it", (n) => {
    const seat = SEATS.find((s) => s.id === `chair-green-${n}`)!;
    const back = OCCLUDERS.find((o) => o.id === `chair-green-${n}`)!;
    expect(seat.sit.y).toBeLessThan(back.baseY);
    expect(seat.sit.x).toBeGreaterThan(back.x);
    expect(seat.sit.x).toBeLessThan(back.x + 101);
  });
});

describe("backrests beside a seat", () => {
  it.each([
    ["armchair-green", "armchair-green-back", "right"],
    ["couch-teal-1", "couch-teal-back", "left"],
  ])("%s's backrest covers the sitter's back", (seatId, backId, side) => {
    const seat = SEATS.find((s) => s.id === seatId)!;
    const back = OCCLUDERS.find((o) => o.id === backId)!;
    expect(seat.sit.y).toBeLessThan(back.baseY);
    expect(seat.sit.y).toBeGreaterThan(back.y);
    if (side === "right") expect(back.x).toBeGreaterThan(seat.sit.x);
    else expect(back.x).toBeLessThan(seat.sit.x);
  });
});

describe("sitting in a green chair", () => {
  it("keeps the sitter's seat above the bottom of the backrest", () => {
    for (const n of [1, 2, 3, 4]) {
      const seat = SEATS.find((s) => s.id === `chair-green-${n}`)!;
      expect(seat.sit.y, seat.id).toBeLessThanOrEqual(950);
    }
  });
});

describe("standing in front of the red armchairs", () => {
  it.each([
    ["armchair-1", "armchair-red-1"],
    ["armchair-2", "armchair-red-2"],
  ])("%s covers its sitter but not anyone standing just in front of it", (occluderId, seatId) => {
    const chair = OCCLUDERS.find((o) => o.id === occluderId)!;
    const seat = SEATS.find((s) => s.id === seatId)!;
    expect(seat.sit.y).toBeLessThan(chair.baseY);
    let front = seat.sit.y;
    while (isBlocked(seat.sit.x, front)) front++;
    expect(front).toBeLessThanOrEqual(chair.baseY);
    expect(isBlocked(seat.sit.x, chair.baseY - 1)).toBe(true);
  });
});

describe("sitting in a white chair", () => {
  it.each([
    ["stool-1", 258],
    ["stool-2", 433],
  ])("%s sits the player on the seat inside the shell", (id, seatLine) => {
    const seat = SEATS.find((s) => s.id === id)!;
    expect(Math.abs(seat.sit.y - seatLine)).toBeLessThanOrEqual(10);
  });
});

describe("booth backs", () => {
  it.each([1, 2, 3, 4])("booth %i's partition and back cushion cover the sitter's back", (n) => {
    const seat = SEATS.find((s) => s.id === `booth-${n}`)!;
    const back = OCCLUDERS.find((o) => o.id === `booth-${n}-back`)!;
    expect(seat.sit.y).toBeLessThan(back.baseY);
    if (seat.facing === "right") expect(back.x).toBeLessThan(seat.sit.x);
    else expect(back.x).toBeGreaterThan(seat.sit.x);
  });
});

describe("the desk chair's arm", () => {
  it("covers the sitter", () => {
    const seat = SEATS.find((s) => s.id === "office-chair")!;
    const arm = OCCLUDERS.find((o) => o.id === "office-chair-arm")!;
    expect(seat.sit.y).toBeLessThan(arm.baseY);
    expect(seat.sit.x).toBeGreaterThan(arm.x);
    expect(seat.sit.x).toBeLessThan(arm.x + 96);
  });
});

describe("in front of the green chairs", () => {
  it("keeps feet below the chair legs so nobody stands over a chair", () => {
    for (const cx of [902, 1092, 1332, 1512]) {
      expect(isBlocked(cx, 1015), String(cx)).toBe(true);
      expect(isBlocked(cx, 1030), String(cx)).toBe(false);
    }
  });
});

describe("things that open", () => {
  it.each([
    ["black-fridge", "black-fridge-open.png"],
    ["ottoman-1", "ottoman-open-1.png"],
    ["ottoman-2", "ottoman-open-2.png"],
  ])("%s opens to its art and is clickable from open floor", async (id, file) => {
    const { existsSync } = await import("node:fs");
    const it = INTERACTABLES.find((i) => i.id === id)!;
    expect(it.overlay).toBeDefined();
    expect(it.overlayShows ?? "open").toBe("open");
    expect(existsSync(new URL(`../../../assets/alumni-lab/${file}`, import.meta.url))).toBe(true);
    const { x, y, w, h } = it.rect;
    expect(hotspotAtPoint(x + w / 2, y + h / 2)?.target.id).toBe(id);
    expect(isBlocked(it.at.x, it.at.y)).toBe(false);
  });
});

describe("the walkway between the counter and the work table", () => {
  it("is wide enough to walk down", () => {
    for (let y = 400; y <= 470; y += 10) {
      const open = [1725, 1735, 1745, 1755, 1765, 1775].filter((x) => !isBlocked(x, y));
      expect(open.length, String(y)).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("sitting on an ottoman", () => {
  it.each(["ottoman-1", "ottoman-2"])("%s has a seat on top and still opens on click", (id) => {
    const seat = SEATS.find((s) => s.id === id)!;
    const box = INTERACTABLES.find((i) => i.id === id)!;
    expect(seat.sit.y).toBeLessThan(box.rect.y + box.rect.h - 40);
    expect(seat.sit.x).toBeGreaterThan(box.rect.x);
    expect(seat.sit.x).toBeLessThan(box.rect.x + box.rect.w);
    expect(isBlocked(seat.at.x, seat.at.y)).toBe(false);
  });
});

describe("an open ottoman's lid", () => {
  it.each(["ottoman-1", "ottoman-2"])("%s stands in front of anyone behind it", (id) => {
    const it = INTERACTABLES.find((i) => i.id === id)!;
    expect(it.overlayBaseY).toBe(it.rect.y + it.rect.h);
    expect(isBlocked(it.rect.x + it.rect.w / 2, it.overlayBaseY! - 1)).toBe(true);
    expect(it.overlay!.y).toBeLessThan(it.rect.y);
  });

  it("only applies to the ottomans", () => {
    expect(INTERACTABLES.filter((i) => i.overlayBaseY !== undefined).map((i) => i.id)).toEqual(["ottoman-1", "ottoman-2"]);
  });
});

describe("booth seats", () => {
  it.each([
    ["booth-1", 1126, 1],
    ["booth-3", 1544, 1],
    ["booth-2", 1448, -1],
    ["booth-4", 1864, -1],
  ])("%s sits on the cushion, clear of the back", (id, backEdge, side) => {
    const seat = SEATS.find((s) => s.id === id)!;
    expect((seat.sit.x - backEdge) * side).toBeGreaterThanOrEqual(30);
    expect(OCCLUDERS.some((o) => o.id === `${id}-back`)).toBe(true);
  });
});
