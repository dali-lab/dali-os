import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SKIN_TONES,
  EYE_COLORS,
  HAIR_COLORS,
  HAIRSTYLES,
  DEFAULT_AVATAR,
  isAvatarConfig,
  avatarPaletteMap,
  swapPalette,
  hexToRgb,
  idleFrameIndex,
  walkFrameIndex,
  sitFrameIndex,
  WALK_FRAME_MS,
  buildAvatarSprite,
  buildIdleFrames,
  IDLE_FRAME_MS,
  IDLE_HEAD_DIPS,
  OUTFITS,
  FACES,
  ITEMS,
  STORE,
  storeEntry,
  unownedParts,
  recolorShirt,
  outfitColor,
  storedAvatar,
  type AvatarConfig,
  DANCE_FRAME_MS,
  DANCE_HAIR,
  danceFrameIndex, putOn, takeOff, wornItems,
  BOTTOMS,
  SHOES,
  lookFor,
  dressBody,
  patternAt,
  sleeveMask,
  type View,
  FRAME,
  FRAME_VIEW,
  SPRITE_VIEW,
  framePortrait,
} from "../pixel-avatar";

describe("catalogs", () => {
  it("has unique keys per catalog", () => {
    for (const catalog of [SKIN_TONES, EYE_COLORS, HAIR_COLORS, HAIRSTYLES] as const) {
      const keys = catalog.map((o) => o.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.length).toBeGreaterThan(0);
    }
  });

  it("names a distinct sheet per hairstyle", () => {
    const assets = HAIRSTYLES.map((h) => h.asset);
    expect(new Set(assets).size).toBe(assets.length);
  });

  it("accepts the default config", () => {
    expect(isAvatarConfig(DEFAULT_AVATAR)).toBe(true);
  });
});

describe("isAvatarConfig", () => {
  it("accepts every catalog value in each slot", () => {
    for (const s of SKIN_TONES) expect(isAvatarConfig({ ...DEFAULT_AVATAR, skinTone: s.key })).toBe(true);
    for (const e of EYE_COLORS) expect(isAvatarConfig({ ...DEFAULT_AVATAR, eyeColor: e.key })).toBe(true);
    for (const h of HAIR_COLORS) expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairColor: h.key })).toBe(true);
    for (const h of HAIRSTYLES) expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairstyle: h.key })).toBe(true);
  });

  it("accepts a custom hex in each color slot, but not for hairstyle", () => {
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, skinTone: "#8a5a33" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, eyeColor: "#FF8800" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairColor: "#123abc" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairstyle: "#123abc" })).toBe(false);
  });

  it("rejects unknown values, malformed hex, missing fields and non-objects", () => {
    expect(isAvatarConfig(null)).toBe(false);
    expect(isAvatarConfig("fair")).toBe(false);
    expect(isAvatarConfig({ skinTone: "fair", eyeColor: "brown", hairstyle: "short" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, skinTone: "neon" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, skinTone: "#12345" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, skinTone: "#12345g" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, eyeColor: "laser" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairColor: "laser" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, hairstyle: "mohawk" })).toBe(false);
  });
});

describe("avatarPaletteMap", () => {
  const config: AvatarConfig = {
    skinTone: "deep",
    eyeColor: "blue",
    hairColor: "blonde",
    hairstyle: "bun",
  };

  it("maps the sheet's skin, hand and iris grays to the chosen colors", () => {
    const map = avatarPaletteMap(config);
    const tone = SKIN_TONES.find((s) => s.key === "deep")!;
    const eye = EYE_COLORS.find((e) => e.key === "blue")!;
    expect(map["183,181,178"]).toEqual(hexToRgb(tone.base));
    expect(map["141,136,131"]).toEqual(hexToRgb(tone.shade));
    expect(map["210,210,210"]).toEqual(hexToRgb(tone.base));
    expect(map["69,66,66"]).toEqual(hexToRgb(eye.dark));
    expect(map["91,91,91"]).toEqual(hexToRgb(eye.light));
  });

  it("lightens the hair highlight gray toward white", () => {
    const map = avatarPaletteMap(config);
    const base = map["52,52,52"];
    const light = map["74,74,74"];
    expect(light.every((c, i) => c > base[i] && c <= 255)).toBe(true);
  });

  it("tints the hair grays from the chosen hair color, outline darker than base", () => {
    const map = avatarPaletteMap(config);
    expect(map["52,52,52"]).toEqual(hexToRgb(HAIR_COLORS.find((h) => h.key === "blonde")!.base));
    const outline = map["33,31,31"];
    expect(outline[0]).toBeLessThan(map["52,52,52"][0]);
    expect(map["20,20,20"][0]).toBeLessThan(outline[0]);
  });

  it("softens the eye whites toward the skin tone instead of pure white", () => {
    const deep = avatarPaletteMap(config)["244,243,243"];
    const fair = avatarPaletteMap({ ...config, skinTone: "fair" })["244,243,243"];
    // Darker skin gets a dimmer, warmer sclera; never pure white.
    expect(deep[0]).toBeLessThan(fair[0]);
    expect(deep[0]).toBeLessThan(255);
    expect(deep[0]).toBeGreaterThan(deep[2]);
    const shade = avatarPaletteMap(config)["223,220,220"];
    expect(shade[0]).toBeLessThan(deep[0]);
  });

  it("darkens the mouth from the skin base", () => {
    const map = avatarPaletteMap(config);
    const base = hexToRgb(SKIN_TONES.find((s) => s.key === "deep")!.base);
    expect(map["102,102,102"][0]).toBeLessThan(base[0]);
  });

  it("leaves the sweater's fold shading alone", () => {
    expect(avatarPaletteMap(config)["206,205,205"]).toBeUndefined();
  });

  it("resolves custom hex colors in every slot", () => {
    const map = avatarPaletteMap({
      skinTone: "#8a5a33",
      eyeColor: "#ff8800",
      hairColor: "#123abc",
      hairstyle: "short",
    });
    expect(map["183,181,178"]).toEqual([0x8a, 0x5a, 0x33]);
    expect(map["91,91,91"]).toEqual([0xff, 0x88, 0x00]);
    expect(map["69,66,66"][0]).toBeLessThan(0xff);
    expect(map["52,52,52"]).toEqual([0x12, 0x3a, 0xbc]);
    const shade = map["141,136,131"];
    expect(shade[0]).toBeLessThan(0x8a);
  });

  it("falls back to defaults for retired stored keys", () => {
    const map = avatarPaletteMap({
      skinTone: "retired",
      eyeColor: "retired",
      hairColor: "retired",
      hairstyle: "short",
    } as never);
    expect(map["183,181,178"]).toEqual(hexToRgb(SKIN_TONES[1].base));
    expect(map["69,66,66"]).toEqual(hexToRgb(EYE_COLORS[0].dark));
    expect(map["52,52,52"]).toEqual(hexToRgb(HAIR_COLORS[0].base));
  });
});

describe("swapPalette", () => {
  it("replaces mapped colors, leaves others and alpha alone", () => {
    // Three pixels: skin gray, outline black, transparent skin gray.
    const data = new Uint8ClampedArray([
      183, 181, 178, 255,
      0, 0, 0, 255,
      183, 181, 178, 0,
    ]);
    swapPalette(data, { "183,181,178": [10, 20, 30] });
    expect([...data.slice(0, 4)]).toEqual([10, 20, 30, 255]);
    expect([...data.slice(4, 8)]).toEqual([0, 0, 0, 255]);
    expect([...data.slice(8, 12)]).toEqual([183, 181, 178, 0]);
  });
});

describe("idleFrameIndex", () => {
  it("steps through every frame and loops", () => {
    const n = IDLE_HEAD_DIPS.length;
    const seen = Array.from({ length: n + 1 }, (_, i) => idleFrameIndex(i * IDLE_FRAME_MS));
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 0]);
  });

  it("has one head dip per frame in the base strip", () => {
    const png = readFileSync(new URL("../../../assets/alumni-lab/avatar/base.png", import.meta.url));
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect(width / IDLE_HEAD_DIPS.length).toBe(64);
    expect(height).toBe(100);
  });
});

describe("walkFrameIndex", () => {
  it("steps through all eight frames and loops", () => {
    const seen = Array.from({ length: 9 }, (_, i) => walkFrameIndex(i * WALK_FRAME_MS));
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
  });
});

describe("sitFrameIndex", () => {
  it("sits down once and holds the last frame", () => {
    expect([-5, 0, 100, 800, 5000].map(sitFrameIndex)).toEqual([0, 0, 1, 8, 8]);
  });
});

describe("buildAvatarSprite", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cuts one frame per idle pose and moves the hair with the head", async () => {
    const calls: unknown[][][] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const drawn: unknown[][] = [];
        calls.push(drawn);
        const ctx = {
          drawImage: (...args: unknown[]) => drawn.push(args),
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          putImageData: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          scale: () => {},
        };
        return { getContext: () => ctx };
      },
    });
    vi.stubGlobal(
      "Image",
      class {
        onload = () => {};
        set src(_: string) {
          queueMicrotask(() => this.onload());
        }
      },
    );

    const { frames, walkDown, walkSide, walkUp, sit } = await buildAvatarSprite(DEFAULT_AVATAR, {
      base: "base.png",
      walkDown: "walk-down.png",
      walkSide: "walk-side.png",
      walkUp: "walk-up.png",
      sit: { down: "d.png", up: "u.png", left: "l.png", right: "r.png" },
      hairBack: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
      hairSide: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
      hair: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
    });

    expect(frames).toHaveLength(9);
    const [, , , ...perFrame] = calls;
    expect(walkDown).toHaveLength(8);
    const idle = perFrame.slice(0, 9);
    const walk = perFrame.slice(9, 17);
    const side = perFrame.slice(17, 26);
    const up = perFrame.slice(26, 35);
    const sitting = perFrame.slice(35);
    for (const frames of Object.values(sit)) expect(frames).toHaveLength(9);
    const [satDown, satUp, satLeft, satRight] = [0, 9, 18, 27].map((from) => sitting.slice(from, from + 9));
    expect(satDown.map((d) => d[1][2])).toEqual([0, 0, 0, 4, 13, 13, 13, 13, 13]);
    expect(satUp.map((d) => d[1][2])).toEqual([-1, 5, 13, 17, 17, 17, 17, 17, 17]);
    expect(satRight.map((d) => d[1][1])).toEqual([0, 0, 0, -1, -5, -8, -9, -9, -9]);
    // Mirrored hair is drawn at the negated offset.
    expect(satLeft.map((d) => Number(d[1][1]) + 0)).toEqual([-1, 0, 1, 1, 1, -1, -1, -1, -1]);
    expect(walkUp).toHaveLength(9);
    expect(up.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(up.map((d) => d[1][1])).toEqual([0, 0, 0, 0, -1, -1, -1, -1, 0]);
    expect(up.map((d) => d[1][2])).toEqual([-1, -1, 0, 1, 0, -1, 0, 1, 0]);
    expect(walkSide).toHaveLength(9);
    expect(side.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(side.map((d) => d[1][2])).toEqual([0, 0, 1, 1, 0, 0, 0, 1, 1]);
    expect(idle.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(idle.map((d) => d[1][2])).toEqual([0, 0, 1, 3, 3, 1, 0, 0, 0]);
    expect(walk.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448]);
    expect(walk.map((d) => d[1][1])).toEqual([0, 0, 0, -1, -2, -2, -1, 0]);
    expect(walk.map((d) => d[1][2])).toEqual([1, 1, 0, 0, 1, 1, 0, 0]);
  });
});

describe("danceFrameIndex", () => {
  it("steps through the dance strip and loops", () => {
    expect([0, DANCE_FRAME_MS - 1, DANCE_FRAME_MS, DANCE_FRAME_MS * 9, -50].map(danceFrameIndex)).toEqual([0, 0, 1, 0, 0]);
    expect(DANCE_HAIR).toHaveLength(9);
  });
});

describe("buildAvatarSprite dance", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubCanvas(ops: string[] = []) {
    const calls: unknown[][][] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const drawn: unknown[][] = [];
        calls.push(drawn);
        const ctx = {
          globalCompositeOperation: "source-over",
          drawImage(...args: unknown[]) {
            drawn.push(args);
            ops.push(this.globalCompositeOperation);
          },
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          putImageData: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          scale: () => {},
        };
        return { getContext: () => ctx };
      },
    });
    vi.stubGlobal(
      "Image",
      class {
        onload = () => {};
        set src(_: string) {
          queueMicrotask(() => this.onload());
        }
      },
    );
    return calls;
  }

  const assets = (dance?: string) => ({
    base: "base.png",
    walkDown: "walk-down.png",
    walkSide: "walk-side.png",
    walkUp: "walk-up.png",
    sit: { down: "d.png", up: "u.png", left: "l.png", right: "r.png" },
    ...(dance ? { dance } : {}),
    hairBack: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
    hairSide: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
    hair: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
  });

  it("cuts a dance frame per pose with the hair following the head", async () => {
    const calls = stubCanvas();
    const sprites = await buildAvatarSprite(DEFAULT_AVATAR, assets("dance.png"));
    expect(sprites.dance).toHaveLength(9);
    const dance = calls.filter((drawn) => drawn.length >= 2 && drawn[0][0] !== undefined).slice(-9 - 36, -36);
    expect(dance.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(dance.map((d) => [d[1][1], d[1][2]])).toEqual(DANCE_HAIR.map(([x, y]) => [x, y]));
  });

  it("builds only the idle strip, the same as the full sprite's, from the front-facing sheets", async () => {
    const wings = { front: "f.png", side: "s.png", back: "b.png", frontBehind: "fb.png", sideBehind: "sb.png" };
    const look = { ...DEFAULT_AVATAR, face: "wink", items: ["wings"] };
    const art = { ...assets(), faces: { wink: "face-wink.png" }, items: { wings } };
    const positions = (calls: unknown[][][]) => calls.map((drawn) => drawn.map((args) => args.slice(1)));
    const full = stubCanvas();
    await buildAvatarSprite(look, art);
    const fullIdle = positions(full).filter((d) => d.length >= 4).slice(0, 9);
    vi.unstubAllGlobals();
    const idle = stubCanvas();
    expect(await buildIdleFrames(look, art)).toHaveLength(9);
    expect(positions(idle).slice(-9)).toEqual(fullIdle);
    expect(idle).toHaveLength(9 + 4);
  });

  it("draws a bought face on every front-facing frame and nowhere else", async () => {
    const draws = async (face?: string) => {
      const calls = stubCanvas();
      await buildAvatarSprite({ ...DEFAULT_AVATAR, face }, { ...assets(), faces: { wink: "face-wink.png" } });
      vi.unstubAllGlobals();
      return calls.reduce((n, drawn) => n + drawn.length, 0);
    };
    const plain = await draws("default");
    expect(await draws(undefined)).toBe(plain);
    const idle = 9;
    const walkingTowardYou = 8;
    const sittingFacingYou = 9;
    const loadingTheFace = 1;
    expect(await draws("wink")).toBe(plain + idle + walkingTowardYou + sittingFacingYou + loadingTheFace);
  });

  it("draws wings behind the body from the front and side, and over it from the back", async () => {
    const wings = { front: "f.png", side: "s.png", back: "b.png", frontBehind: "fb.png", sideBehind: "sb.png" };
    const ops: string[] = [];
    stubCanvas(ops);
    const sprites = await buildAvatarSprite({ ...DEFAULT_AVATAR, items: ["wings"] }, { ...assets(), items: { wings } });
    vi.unstubAllGlobals();
    const facing = sprites.frames.length + sprites.walkDown.length + sprites.sit.down.length;
    const sideways = sprites.walkSide.length + sprites.sit.left.length + sprites.sit.right.length;
    expect(ops.filter((op) => op === "destination-over")).toHaveLength(facing + sideways);
    expect(ops.every((op, i) => op === "source-over" || i === ops.length - 1 || ops[i + 1] === "source-over")).toBe(true);

    const plainOps: string[] = [];
    stubCanvas(plainOps);
    await buildAvatarSprite(DEFAULT_AVATAR, assets());
    vi.unstubAllGlobals();
    const away = sprites.walkUp.length + sprites.sit.up.length;
    const loads = Object.keys(wings).length;
    expect(ops.length - plainOps.length).toBe(2 * (facing + sideways) + away + loads);
  });

  it("draws only the layers an accessory has", async () => {
    const ops: string[] = [];
    stubCanvas(ops);
    await buildAvatarSprite({ ...DEFAULT_AVATAR, items: ["glasses"] }, { ...assets(), items: { glasses: { front: "f.png", side: "s.png" } } });
    vi.unstubAllGlobals();
    expect(ops).not.toContain("destination-over");
  });

  it("has no dance strip when the sheet isn't there", async () => {
    stubCanvas();
    expect((await buildAvatarSprite(DEFAULT_AVATAR, assets())).dance).toBeUndefined();
  });
});

describe("hexToRgb", () => {
  it("parses hex colors", () => {
    expect(hexToRgb("#ffffff")).toEqual([255, 255, 255]);
    expect(hexToRgb("#0a1b2c")).toEqual([10, 27, 44]);
  });
});

describe("store", () => {
  it("sells only priced parts, each with a unique id", () => {
    const ids = STORE.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of STORE) expect(e.price).toBeGreaterThan(0);
    expect(STORE.some((e) => e.id === "outfit:dali" || e.id === "item:none")).toBe(false);
    expect(STORE.filter((e) => e.kind === "outfit")).toHaveLength(OUTFITS.length - 1);
    expect(STORE.filter((e) => e.kind === "item")).toHaveLength(ITEMS.length - 1);
  });

  it("ships front and side art for every item", () => {
    for (const item of ITEMS.filter((i) => i.key !== "none")) {
      for (const view of ["front", "side"]) {
        const png = readFileSync(new URL(`../../../assets/alumni-lab/avatar/item-${item.key}-${view}.png`, import.meta.url));
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([64, 100]);
      }
    }
  });

  it("sells a mustache and a beard that can be worn together, leaving the mouth showing", () => {
    expect(ITEMS.find((i) => i.key === "mustache")).toMatchObject({ slot: "lip", rarity: "B" });
    expect(ITEMS.find((i) => i.key === "beard")).toMatchObject({ slot: "chin", rarity: "A" });
    expect(putOn(putOn([], "mustache"), "beard")).toEqual(["mustache", "beard"]);
    const opaque = (file: string) => {
      const { width, height, data } = decodePng(file);
      const rows = new Set<number>();
      const cols = new Set<number>();
      for (let i = 0; i < width * height; i++) if (data[i * 4 + 3]) (rows.add(Math.floor(i / width)), cols.add(i % width));
      return { top: Math.min(...rows), bottom: Math.max(...rows), left: Math.min(...cols), right: Math.max(...cols) };
    };
    const mustache = opaque("item-mustache-front.png");
    expect(mustache.top).toBe(33);
    const tips = decodePng("item-mustache-front.png");
    for (let x = 30; x <= 36; x++) expect(tips.data[(35 * tips.width + x) * 4 + 3]).toBe(0);
    expect((mustache.left + mustache.right) / 2).toBe(33);
    const beard = opaque("item-beard-front.png");
    expect(beard.bottom).toBe(40);
    expect(beard.top).toBeLessThan(mustache.top);
    const { width, data } = decodePng("item-beard-front.png");
    for (const y of [34, 35, 36]) for (let x = 31; x <= 35; x++) expect(data[(y * width + x) * 4 + 3]).toBe(0);
    expect(opaque("item-beard-side.png").left).toBeGreaterThan(30);
  });

  it("draws the straw hat with a red band over a brim wider than its crown, from every side", () => {
    expect(ITEMS.find((i) => i.key === "strawhat")).toMatchObject({ label: "Straw hat", slot: "head", rarity: "A" });
    for (const view of ["front", "side", "back"]) {
      const { width, data } = decodePng(`item-strawhat-${view}.png`);
      const span = (y: number) => [...Array(width).keys()].filter((x) => data[(y * width + x) * 4 + 3] > 0).length;
      const rgb = (x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
      const mid = view === "side" ? 29 : 32;
      expect(rgb(mid, 13)).toEqual([184, 46, 44]);
      expect(span(16)).toBeGreaterThan(span(8) * 1.5);
      expect(rgb(mid - 2, 8)[0]).toBeGreaterThan(150);
    }
  });

  it("ships front, side and back art for every hairstyle", () => {
    for (const style of HAIRSTYLES) {
      const n = style.asset.replace("hair-", "");
      const sizes = [`hair-${n}`, `hair-side-${n}`, `hair-back-${n}`].map((name) => {
        const png = readFileSync(new URL(`../../../assets/alumni-lab/avatar/${name}.png`, import.meta.url));
        return [png.readUInt32BE(16), png.readUInt32BE(20)];
      });
      expect(sizes, style.key).toEqual([[320, 500], [64, 100], [64, 100]]);
    }
  });

  it("sells the new hairstyles and keeps the starter ones free", () => {
    expect(HAIRSTYLES.slice(0, 9).every((h) => h.price === 0 && !h.rarity)).toBe(true);
    const paid = STORE.filter((e) => e.kind === "hair");
    expect(paid.map((e) => e.key)).toEqual(["slick", "swept", "cloud", "waves", "sidetail", "curlybuns", "ringlets"]);
    expect(paid.filter((e) => e.rarity === "S").map((e) => e.label)).toEqual(["Side ponytail", "Curly buns", "Curly twin tails"]);
  });

  it("looks up store ids and nothing else", () => {
    expect(storeEntry("item:glasses")?.price).toBe(80);
    expect(storeEntry("glasses")).toBeNull();
    expect(storeEntry(undefined)).toBeNull();
  });

  it("lists the worn parts that still need buying", () => {
    const look = { ...DEFAULT_AVATAR, outfit: "dali", items: ["glasses", "crown"] };
    expect(unownedParts(DEFAULT_AVATAR, [])).toEqual([]);
    expect(unownedParts(look, [])).toEqual(["item:glasses", "item:crown"]);
    expect(unownedParts(look, ["item:glasses"])).toEqual(["item:crown"]);
    expect(unownedParts(look, ["item:glasses", "item:crown"])).toEqual([]);
    expect(unownedParts({ ...DEFAULT_AVATAR, items: undefined, item: "glasses" }, [])).toEqual(["item:glasses"]);
    expect(unownedParts({ skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob" }, [])).toEqual([]);
  });

  it("accepts saved looks with or without an outfit and item", () => {
    expect(isAvatarConfig({ skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, outfit: "dali", item: "blush" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, outfit: "navy" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, item: "tiara" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, item: "crown" })).toBe(true);
  });

  it("sells every face but the default, and checks a worn face is owned", () => {
    expect(STORE.filter((e) => e.kind === "face").map((e) => e.id)).toEqual(FACES.slice(1).map((f) => `face:${f.key}`));
    expect(storeEntry("face:default")).toBeNull();
    expect(unownedParts({ ...DEFAULT_AVATAR, face: "hearts" }, [])).toEqual(["face:hearts"]);
    expect(unownedParts({ ...DEFAULT_AVATAR, face: "hearts" }, ["face:hearts"])).toEqual([]);
    expect(unownedParts({ ...DEFAULT_AVATAR, face: "default" }, [])).toEqual([]);
  });

  it("accepts known faces and swaps a face that's no longer sold for the default", () => {
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, face: "wink" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, face: "frown" })).toBe(false);
    expect(storedAvatar({ ...DEFAULT_AVATAR, face: "frown" })?.face).toBe("default");
    expect(storedAvatar({ ...DEFAULT_AVATAR, face: "wink" })?.face).toBe("wink");
  });

  it("gives everyone the white top and teal pants free and prices every other piece with a rank", () => {
    expect(OUTFITS.filter((o) => o.price === 0).map((o) => o.key)).toEqual(["dali"]);
    expect(BOTTOMS.filter((b) => b.price === 0).map((b) => b.key)).toEqual(["pants"]);
    for (const piece of [...OUTFITS, ...BOTTOMS].filter((p) => p.price > 0)) expect(piece.rarity).toMatch(/^[SAB]$/);
    expect(STORE.filter((e) => e.kind === "bottom")).toHaveLength(BOTTOMS.length - 1);
    expect(new Set([...OUTFITS, ...BOTTOMS].map((p) => p.key)).size).toBe(OUTFITS.length + BOTTOMS.length);
  });

  it("reads a look saved with one accessory as a list, and drops accessories no longer sold", () => {
    const { items: _none, ...old } = DEFAULT_AVATAR;
    expect(storedAvatar({ ...old, item: "glasses" })).toEqual({ ...old, items: ["glasses"] });
    expect(storedAvatar({ ...old, item: "none" })).toEqual({ ...old, items: [] });
    expect(storedAvatar({ ...old, items: ["halo", "tiara", "glasses"] })).toEqual({ ...old, items: ["glasses", "halo"] });
  });

  it("stacks accessories, swapping out one that sits in the same spot", () => {
    expect(putOn([], "glasses")).toEqual(["glasses"]);
    expect(putOn(["blush", "glasses"], "clownnose")).toEqual(["blush", "glasses", "clownnose"]);
    expect(putOn(["glasses", "halo"], "wings")).toEqual(["glasses", "halo", "wings"]);
    expect(putOn(["glasses", "halo"], "sunglasses")).toEqual(["halo", "sunglasses"]);
    expect(putOn(["clownhat"], "crown")).toEqual(["crown"]);
    expect(putOn(["crown", "horns", "halo"], "horns")).toEqual(["crown", "halo", "horns"]);
    expect(putOn(["glasses", "halo"], "none")).toEqual([]);
    expect(takeOff(["glasses", "halo"], "glasses")).toEqual(["halo"]);
    expect(wornItems({ items: ["wings", "glasses"] })).toEqual(["glasses", "wings"]);
    expect(wornItems({ item: "none" })).toEqual([]);
  });

  it("rejects a saved list with repeats, unknown keys or two things in one spot", () => {
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: ["glasses", "halo", "wings", "tail"] })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: ["glasses", "glasses"] })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: ["glasses", "sunglasses"] })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: ["none"] })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: ["tiara"] })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, items: "glasses" })).toBe(false);
  });

  it("puts a saved avatar in a top that's no longer sold back in the DALI sweatshirt", () => {
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "navy", items: ["glasses"] })).toEqual({ ...DEFAULT_AVATAR, outfit: "dali", items: ["glasses"] });
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "dali" })).toEqual({ ...DEFAULT_AVATAR, outfit: "dali" });
    expect(storedAvatar({ skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob" })?.outfit).toBeUndefined();
    expect(storedAvatar({ ...DEFAULT_AVATAR, hairstyle: "mohawk" })).toBeNull();
    expect(storedAvatar(null)).toBeNull();
    expect(storedAvatar("bob")).toBeNull();
  });
});

describe("recolorShirt", () => {
  const W = 6;
  const H = 5;
  const paint = (cells: string[]) => {
    const data = new Uint8ClampedArray(W * H * 4);
    cells.forEach((row, y) =>
      [...row].forEach((c, x) => {
        const rgb = c === "w" ? [254, 253, 253] : c === "f" ? [193, 190, 188] : c === "s" ? [183, 181, 178] : [0, 0, 0];
        data.set([...rgb, c === "." ? 0 : 255], (y * W + x) * 4);
      }),
    );
    return data;
  };
  const at = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];

  it("dyes a cloth-sized patch and keeps its folds darker", () => {
    const data = paint(["wwwwww", "wwwwww", "wwffww", "wwwwww", "wwwwww"]);
    recolorShirt(data, W, H, [100, 50, 200]);
    expect(at(data, 0, 0)).toEqual([100, 50, 200]);
    const fold = at(data, 2, 2);
    expect(fold[0]).toBeLessThan(100);
    expect(fold[0]).toBeGreaterThan(40);
  });

  it("leaves small white glints and other colors alone", () => {
    const data = paint(["w.....", "..ss..", "......", "....ww", "......"]);
    recolorShirt(data, W, H, [100, 50, 200]);
    expect(at(data, 0, 0)).toEqual([254, 253, 253]);
    expect(at(data, 4, 3)).toEqual([254, 253, 253]);
    expect(at(data, 2, 1)).toEqual([183, 181, 178]);
  });

  it("maps outfit keys to their dye, and white DALI to none", () => {
    expect(outfitColor("dali")).toBeNull();
    expect(outfitColor(undefined)).toBeNull();
    expect(outfitColor("navy")).toBeNull();
  });
});

// Minimal decoder for the 8-bit RGBA sheets in the repo.
function decodePng(file: string): { width: number; height: number; data: Uint8Array } {
  const png = readFileSync(new URL(`../../../assets/alumni-lab/avatar/${file}`, import.meta.url));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25]]).toEqual([8, 6]);
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
    at += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? data[y * stride + x - 4] : 0;
      const b = y > 0 ? data[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? data[(y - 1) * stride + x - 4] : 0;
      const p = a + b - c;
      const pred =
        filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4
          ? (Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c)
          : 0;
      data[y * stride + x] = (v + pred) & 255;
    }
  }
  return { width, height, data };
}

describe("body sheets", () => {
  const SKIN = new Set(["183,181,178", "141,136,131"]);
  const SWEATER = new Set(["254,253,253", "250,250,250", "237,237,237", "226,226,226", "201,200,199", "193,190,188"]);

  it.each(["base.png", "walk-down.png", "walk-side.png", "walk-up.png", "sit-down.png", "sit-up.png", "sit-left.png", "sit-right.png"])(
    "%s paints the sweater's folds in sweater gray, never skin gray",
    (file) => {
      const { width, height, data } = decodePng(file);
      const rgb = (x: number, y: number) =>
        data[(y * width + x) * 4 + 3] === 0 ? "" : [0, 1, 2].map((k) => data[(y * width + x) * 4 + k]).join(",");
      const strays: string[] = [];
      for (let frame = 0; frame < width / 64; frame++) {
        let top = height;
        for (let y = 0; y < height && top === height; y++)
          for (let x = frame * 64; x < frame * 64 + 64; x++) if (rgb(x, y) === "254,253,253") top = y;
        for (let y = top + 1; y < height - 1; y++)
          for (let x = frame * 64 + 1; x < frame * 64 + 63; x++) {
            if (!SKIN.has(rgb(x, y))) continue;
            const around = [rgb(x - 1, y), rgb(x + 1, y), rgb(x, y - 1), rgb(x, y + 1)];
            if (around.filter((c) => SWEATER.has(c)).length >= 3) strays.push(`${x},${y}`);
          }
      }
      expect(strays).toEqual([]);
    },
  );
});

describe("body sheet sleeves", () => {
  const SKIN = new Set(["183,181,178", "141,136,131"]);
  const SWEATER = new Set([
    "254,253,253", "254,251,251", "250,250,250", "237,237,237", "226,226,226",
    "218,219,218", "208,208,208", "206,205,205", "201,200,199", "193,190,188",
  ]);

  it.each(["base.png", "dance.png", "walk-down.png", "walk-side.png", "walk-up.png", "sit-down.png", "sit-up.png", "sit-left.png", "sit-right.png"])(
    "%s has no skin drawn inside the sweater, so a dyed top shows no skin",
    (file) => {
      const { width, height, data } = decodePng(file);
      const rgb = (x: number, y: number) =>
        data[(y * width + x) * 4 + 3] === 0 ? "" : [0, 1, 2].map((k) => data[(y * width + x) * 4 + k]).join(",");
      const cloth = new Uint8Array(width * height);
      const seen = new Uint8Array(width * height);
      const isSweater = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && SWEATER.has(rgb(x, y));
      for (let start = 0; start < width * height; start++) {
        const sx = start % width;
        const sy = (start - sx) / width;
        if (seen[start] || !isSweater(sx, sy)) continue;
        seen[start] = 1;
        const patch = [start];
        for (let k = 0; k < patch.length; k++) {
          const x = patch[k] % width;
          const y = (patch[k] - x) / width;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            if (isSweater(nx, ny) && !seen[ny * width + nx]) {
              seen[ny * width + nx] = 1;
              patch.push(ny * width + nx);
            }
          }
        }
        if (patch.length >= 20) for (const i of patch) cloth[i] = 1;
      }
      const strays: string[] = [];
      for (let i = 0; i < width * height; i++) {
        if (!cloth[i]) continue;
        const x = i % width;
        let y = (i - x) / width + 1;
        const run: string[] = [];
        while (y < height && SKIN.has(rgb(x, y)) && run.length <= 6) run.push(`${x % 64},${y++}`);
        if (run.length > 0 && run.length <= 6) strays.push(`frame ${Math.floor(x / 64)}: ${run.join(" ")}`);
      }
      expect(strays).toEqual([]);
    },
  );
});

describe("tanks, collars and buttons", () => {
  const SKIN: [number, number, number] = [200, 150, 120];
  const SKIN_SHADE: [number, number, number] = [160, 120, 100];
  const W = 32;
  const H = 16;

  // A wide torso from the shoulders (row 2) down, with the neck showing in skin at the top center.
  function body() {
    const data = new Uint8ClampedArray(W * H * 4);
    const put = (x: number, y: number, c: number[]) => data.set([...c, 255], (y * W + x) * 4);
    for (let y = 2; y <= 14; y++) for (let x = 3; x <= 28; x++) put(x, y, [254, 253, 253]);
    for (let y = 2; y <= 3; y++) for (let x = 15; x <= 16; x++) put(x, y, [183, 181, 178]);
    return data;
  }
  const px = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
  const isSkin = (c: number[]) => [SKIN, SKIN_SHADE].some((s) => s.every((v, k) => v === c[k]));
  const wear = (outfit: string, view: View = "front") => {
    const data = body();
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit })!, SKIN, SKIN_SHADE, view);
    return data;
  };

  it("bares the shoulders of a sleeveless top down to the underarm, leaving straps by the neck", () => {
    for (const outfit of ["lilac", "blackdress"]) {
      for (const view of ["front", "back"] as const) {
        const tank = wear(outfit, view);
        expect(isSkin(px(tank, 4, 2))).toBe(true);
        expect(isSkin(px(tank, 27, 2))).toBe(true);
        expect(isSkin(px(tank, 11, 2))).toBe(false);
        expect(isSkin(px(tank, 21, 2))).toBe(false);
        expect(isSkin(px(tank, 4, 12))).toBe(false);
      }
    }
    expect(isSkin(px(wear("stripes"), 4, 2))).toBe(false);
  });

  it("starts an off-shoulder top straight across below the shoulders, outlined along the top, from every side", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })).toEqual(expect.objectContaining({ sleeves: "none", neck: "off" }));
    for (const view of ["front", "back", "right"] as const) {
      const dress = wear("pinkdress", view);
      for (const x of [4, 11, 18, 21, 27]) {
        for (let y = 2; y <= 6; y++) expect(isSkin(px(dress, x, y))).toBe(true);
        expect(px(dress, x, 7)).toEqual([8, 7, 7]);
      }
      expect(px(dress, 16, 9)).toEqual([233, 138, 166]);
    }
  });

  it("clears outlines and fold shading left on bare shoulders", () => {
    const data = body();
    data.set([3, 4, 4, 255], (4 * W + 12) * 4);
    data.set([3, 4, 4, 255], (4 * W + 20) * 4);
    data.set([193, 190, 188, 255], (5 * W + 8) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })!, SKIN, SKIN_SHADE);
    for (const [x, y] of [[12, 4], [20, 4], [8, 5]]) expect(px(data, x, y)).toEqual(SKIN);
  });

  it("layers a pinstripe vest with a V neck and buttons over a white tee", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "vest" })).toEqual(
      expect.objectContaining({ top: [242, 245, 251], vest: [119, 118, 125], buttons: [20, 19, 24], sleeves: "short" }),
    );
    const front = wear("vest");
    expect(px(front, 16, 4)).toEqual([242, 245, 251]);
    expect(px(front, 10, 8)).toEqual([107, 106, 112]);
    expect(px(front, 17, 8)[0]).toBeGreaterThan(px(front, 18, 8)[0]);

    expect(px(front, 16, 12)).toEqual([20, 19, 24]);
    const back = wear("vest", "back");
    expect(px(back, 16, 5)).toEqual([107, 106, 112]);
    expect(px(front, 16, 14)).toEqual([242, 245, 251]);
    expect(px(back, 16, 12)).not.toEqual([20, 19, 24]);
  });

  it("drapes a navy sailor collar with a white stripe and a big red bow at its point, and a square flap at the back", () => {
    const NAVY = [36, 52, 110];
    const WHITE = [246, 247, 251];
    const RED = [216, 48, 60];
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "sailordress" })).toEqual(
      expect.objectContaining({ sailor: NAVY, bow: RED, skirtColor: [44, 79, 176], pleats: true, full: true }),
    );
    const front = wear("sailordress");
    expect(px(front, 25, 2)).toEqual(NAVY);
    expect(px(front, 7, 2)).toEqual(NAVY);
    expect(px(front, 23, 2)).toEqual(WHITE);
    expect(px(front, 14, 2)).toEqual(WHITE);
    expect(px(front, 20, 6)).toEqual(WHITE);
    expect(px(front, 21, 6)).toEqual(NAVY);
    expect(px(front, 12, 9)).toEqual(RED);
    expect(px(front, 20, 9)).toEqual(RED);
    expect(px(front, 16, 9)).not.toEqual(RED);
    const back = wear("sailordress", "back");
    expect(px(back, 16, 4)).toEqual(NAVY);
    expect(px(back, 16, 8)).toEqual(WHITE);
    expect(px(back, 12, 4)).toEqual(WHITE);
    expect(px(back, 12, 9)).not.toEqual(RED);
    expect(px(back, 24, 4)).toEqual(WHITE);
  });

  it("gives the little black dress a white collar open at the neck and black buttons down the front, and no ribbon", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "blackdress" })).toEqual(
      expect.objectContaining({ ribbon: null, collar: [242, 245, 251], buttons: [8, 7, 10], neck: "crew" }),
    );
    const dress = wear("blackdress");
    expect(px(dress, 13, 2)).toEqual([242, 245, 251]);
    expect(px(dress, 12, 5)).toEqual([206, 208, 213]);
    for (const [x, y] of [[16, 2], [17, 3], [16, 4]]) expect(isSkin(px(dress, x, y))).toBe(true);
    expect(px(dress, 16, 7)).toEqual([8, 7, 10]);
    expect(px(dress, 16, 11)).toEqual([8, 7, 10]);
    expect(px(dress, 16, 9)).not.toEqual([8, 7, 10]);
    const back = wear("blackdress", "back");
    expect(px(back, 16, 7)).not.toEqual([8, 7, 10]);
    expect(px(wear("pinkdress"), 16, 2)).not.toEqual([242, 245, 251]);
  });
});

describe("sleeves and necklines", () => {
  const SHIRT = [254, 253, 253];
  const LINE = [3, 4, 4];
  const SKIN: [number, number, number] = [200, 150, 120];
  const SKIN_SHADE: [number, number, number] = [160, 120, 100];
  const W = 20;
  const H = 16;

  // Shoulders on rows 2 and 3 with a notch at the neck, then a torso between two arms split by outline columns.
  function body() {
    const data = new Uint8ClampedArray(W * H * 4);
    const put = (x: number, y: number, c: number[]) => data.set([...c, 255], (y * W + x) * 4);
    for (let y = 2; y <= 14; y++) {
      for (let x = 1; x <= 18; x++) put(x, y, y >= 4 && (x === 4 || x === 15) ? LINE : SHIRT);
    }
    for (let y = 2; y <= 3; y++) for (let x = 9; x <= 10; x++) put(x, y, [183, 181, 178]);
    return data;
  }
  const px = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
  const isSkin = (c: number[]) => [SKIN, SKIN_SHADE].some((s) => s.every((v, k) => v === c[k]));
  const wear = (outfit: string, view: View = "front") => {
    const data = body();
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit })!, SKIN, SKIN_SHADE, view);
    return data;
  };
  const top = (key: string) => OUTFITS.find((o) => o.key === key)!;

  it("paints stray light pixels inside the sweater with the shirt", () => {
    const data = body();
    data.set([253, 223, 231, 255], (9 * W + 10) * 4);
    data.set([183, 181, 178, 255], (10 * W + 7) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "flannel" })!, SKIN, SKIN_SHADE);
    expect(px(data, 10, 9)).not.toEqual([253, 223, 231]);
    expect(isSkin(px(data, 7, 10))).toBe(false);
    expect(px(data, 7, 10)).not.toEqual([183, 181, 178]);
  });

  it("quilts a puffer jacket into lit bands with dark seams and zips it up the front only", () => {
    const b = { top: 0, bottom: 20, colTop: [] as number[] };
    expect([0, 1, 2, 3, 4, 7].map((y) => patternAt("puffer", 3, y, b as never))).toEqual([1, 0, 0, 2, 1, 2]);
    const look = lookFor({ ...DEFAULT_AVATAR, outfit: "puffer" })!;
    expect(look).toMatchObject({ pattern: "puffer", hood: true, zipper: [185, 188, 198] });
    const zip = (view: View) => {
      const data = wear("puffer", view);
      return [...Array(H).keys()].filter((y) => {
        const c = px(data, 10, y).join();
        return c === "185,188,198" || c === "139,141,149";
      }).length;
    };
    expect(zip("front")).toBeGreaterThan(5);
    expect(zip("back")).toBe(0);
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "red" })?.zipper).toBeNull();
  });

  it("replaces the argyle sweater with a white tulle dress", () => {
    expect(OUTFITS.some((o) => o.key === "argyle")).toBe(false);
    const tulle = OUTFITS.find((o) => o.key === "tulledress")!;
    expect(tulle).toMatchObject({ dress: true, rarity: "S", sleeves: "none", neck: "sweetheart", skirt: "full" });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "tulledress" })).toMatchObject({ dress: true, full: true, cut: "skirt" });
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "argyle" })?.outfit).toBe(DEFAULT_AVATAR.outfit);
  });

  it("ties a big bow on the back of the pink dress, seen only from behind", () => {
    const BOW = [216, 69, 122];
    const count = (data: Uint8ClampedArray) => {
      let n = 0;
      for (let i = 0; i < W * H; i++) if (BOW.every((v, k) => data[i * 4 + k] === v)) n++;
      return n;
    };
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })?.backBow).toEqual(BOW);
    expect(count(wear("pinkdress", "back"))).toBeGreaterThan(30);
    expect(count(wear("pinkdress", "front"))).toBe(0);
    expect(count(wear("pinkdress", "right"))).toBe(0);
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "dotdress" })?.backBow).toBeNull();
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "red" })?.backBow).toBeNull();
  });

  it("finds the arms beside the torso and the shoulders above them", () => {
    const data = body();
    const shirt = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) shirt[i] = data[i * 4] === 254 ? 1 : 0;
    const { sleeve, shoulder } = sleeveMask(shirt, W, H, "front");
    expect(sleeve[8 * W + 2]).toBe(1);
    expect(sleeve[8 * W + 17]).toBe(1);
    expect(sleeve[8 * W + 10]).toBe(0);
    expect(shoulder[2 * W + 2]).toBe(1);
    expect(shoulder[2 * W + 6]).toBe(0);
    const side = sleeveMask(shirt, W, H, "right");
    expect(side.sleeve[8 * W + 10]).toBe(1);
    expect(side.sleeve[8 * W + 17]).toBe(0);
  });

  it("bares the arms below a short sleeve and the whole arm without sleeves", () => {
    expect(top("red").sleeves).toBe("short");
    const tee = wear("red");
    expect(isSkin(px(tee, 2, 4))).toBe(false);
    expect(isSkin(px(tee, 2, 12))).toBe(true);
    expect(isSkin(px(tee, 10, 12))).toBe(false);
    const tank = wear("lilac");
    expect(isSkin(px(tank, 2, 2))).toBe(true);
    expect(isSkin(px(tank, 17, 10))).toBe(true);
    expect(isSkin(px(tank, 10, 10))).toBe(false);
    const sweater = wear("flannel");
    expect(isSkin(px(sweater, 2, 12))).toBe(false);
  });

  it("bares a cuff that the outline keeps apart from the sleeve", () => {
    const data = body();
    for (let x = 1; x <= 3; x++) data.set([...LINE, 255], (7 * W + x) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "red" })!, SKIN, SKIN_SHADE);
    expect(isSkin(px(data, 2, 12))).toBe(true);
    expect(isSkin(px(data, 2, 5))).toBe(false);
    expect(isSkin(px(data, 10, 12))).toBe(false);
  });

  it("smooths a fold line left inside a bare arm", () => {
    const data = body();
    data.set([120, 118, 116, 255], (10 * W + 2) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "lilac" })!, SKIN, SKIN_SHADE);
    expect(isSkin(px(data, 2, 10))).toBe(true);
  });

  it("keeps the back and shoulder covered when a side view bares the arm in front", () => {
    const data = body();
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "lilac" })!, SKIN, SKIN_SHADE, "right");
    expect(isSkin(px(data, 10, 10))).toBe(true);
    expect(isSkin(px(data, 2, 10))).toBe(false);
    expect(isSkin(px(data, 10, 2))).toBe(false);
  });

  it("outlines the cloth where a sleeve ends", () => {
    const tee = wear("red");
    const hem = [...Array(H).keys()].filter((y) => isSkin(px(tee, 2, y)))[0];
    expect(px(tee, 2, hem - 1)).toEqual([8, 7, 7]);
  });

  it("keeps the outline between torso and arm when closing a crewneck", () => {
    expect(px(wear("black"), 4, 5)[0]).toBeLessThan(20);
  });

  it("closes the neck for a crewneck, cuts a scoop lower, and leaves the back alone", () => {
    expect(px(wear("flannel"), 9, 2)).toEqual([183, 181, 178]);
    expect(px(wear("black"), 9, 2)).not.toEqual([183, 181, 178]);
    expect(isSkin(px(wear("black"), 9, 2))).toBe(false);
    expect(isSkin(px(wear("lilac"), 8, 2))).toBe(true);
    expect(px(wear("black", "back"), 9, 2)).toEqual([183, 181, 178]);
  });

  it("mixes sleeve lengths and necklines across the catalog", () => {
    const tops = OUTFITS.filter((o) => o.group === "tops");
    expect(new Set(tops.map((o) => o.sleeves ?? "long"))).toEqual(new Set(["long", "short", "none"]));
    expect(new Set(tops.map((o) => o.neck ?? "v"))).toEqual(new Set(["v", "crew", "scoop"]));
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "lilac" })).toMatchObject({ sleeves: "none", neck: "scoop" });
  });
});

describe("clothes", () => {
  const SHIRT = [254, 253, 253];
  const PANTS = [72, 118, 121];
  const LINE = [3, 4, 4];
  const SKIN: [number, number, number] = [200, 150, 120];
  const SKIN_SHADE: [number, number, number] = [160, 120, 100];
  const W = 12;
  const H = 22;

  // A tiny body: sweater rows 1 to 6, a belt line, then two legs of pants rows 8 to 19 split by an outline column.
  function body() {
    const data = new Uint8ClampedArray(W * H * 4);
    const put = (x: number, y: number, c: number[]) => data.set([...c, 255], (y * W + x) * 4);
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 10; x++) put(x, y, SHIRT);
    for (let x = 1; x <= 10; x++) put(x, 7, LINE);
    for (let y = 8; y <= 19; y++) {
      for (let x = 2; x <= 9; x++) put(x, y, x === 5 || x === 6 ? LINE : PANTS);
    }
    return data;
  }
  const px = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
  const dressed = (config: Partial<typeof DEFAULT_AVATAR>) => {
    const data = body();
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, ...config })!, SKIN, SKIN_SHADE);
    return data;
  };
  const isSkin = (c: number[]) => [SKIN, SKIN_SHADE].some((s) => s.every((v, k) => v === c[k]));

  it("needs no repaint for the white top and teal pants", () => {
    expect(lookFor(DEFAULT_AVATAR)).toBeNull();
    expect(lookFor({ outfit: "nope", bottom: "nope" })).toBeNull();
  });

  it("turns a dress into a skirt in its own color, whatever bottom is picked", () => {
    expect(lookFor({ outfit: "pinkdress", bottom: "jeans" })).toEqual(
      expect.objectContaining({ dress: true, cut: "skirt", top: [233, 138, 166], bottom: [233, 138, 166] }),
    );
    expect(lookFor({ outfit: "dali", bottom: "khakishorts" })).toEqual(expect.objectContaining({ dress: false, cut: "shorts", top: null }));
  });

  it("recolors pants all the way down and leaves the top alone", () => {
    const data = dressed({ bottom: "jeans" });
    expect(px(data, 3, 3)).toEqual(SHIRT);
    for (const y of [8, 13, 19]) expect(isSkin(px(data, 3, y))).toBe(false);
    expect(px(data, 3, 19)).not.toEqual(PANTS);
  });

  it("cuts shorts above the knee and shows skin below", () => {
    const data = dressed({ bottom: "denimshorts" });
    expect(isSkin(px(data, 3, 10))).toBe(false);
    expect(isSkin(px(data, 3, 19))).toBe(true);
    expect(isSkin(px(data, 8, 19))).toBe(true);
  });

  it("cuts minishorts higher than shorts", () => {
    const shorts = dressed({ bottom: "denimshorts" });
    const mini = dressed({ bottom: "denimmini" });
    const bareRows = (data: Uint8ClampedArray) => [...Array(H).keys()].filter((y) => isSkin(px(data, 3, y))).length;
    expect(bareRows(mini)).toBeGreaterThan(bareRows(shorts));
    expect(isSkin(px(mini, 3, 9))).toBe(false);
  });

  it("adds a belt with a buckle, pocket seams and rolled cuffs where a bottom has them", () => {
    const BELT = [74, 48, 34];
    const BUCKLE = [240, 192, 74];
    const belted = dressed({ bottom: "blackpants" });
    const waist = [...Array(W).keys()].map((x) => px(belted, x, 8));
    expect(waist.filter((c) => c.join() === BELT.join()).length).toBeGreaterThan(3);
    expect(waist.filter((c) => c.join() === BUCKLE.join())).toHaveLength(2);
    expect([...Array(W).keys()].some((x) => px(dressed({ bottom: "jeans" }), x, 8).join() === BELT.join())).toBe(false);

    const plain = dressed({ bottom: "redshorts" });
    const cuffed = dressed({ bottom: "denimshorts" });
    const lum = (c: number[]) => c[0] + c[1] + c[2];
    const hem = [...Array(H).keys()].filter((y) => !isSkin(px(cuffed, 3, y)) && isSkin(px(cuffed, 3, y + 1)))[0];
    expect(lum(px(cuffed, 3, hem - 1))).toBeGreaterThan(lum(px(cuffed, 3, hem - 3)));
    expect(plain).not.toEqual(cuffed);
  });

  it("keeps a flared midi skirt fitted over the hips, then flares it wider and longer than a skirt, with folds", () => {
    const widthAt = (data: Uint8ClampedArray, y: number) =>
      [...Array(W).keys()].filter((x) => {
        const c = px(data, x, y);
        return !isSkin(c) && c.join() !== LINE.join() && c.join() !== "0,0,0" && c.join() !== "8,7,7";
      }).length;
    const flare = dressed({ bottom: "flareskirt" });
    const skirt = dressed({ bottom: "blackskirt" });
    expect(widthAt(flare, 9)).toBe(widthAt(flare, 8));
    expect(widthAt(flare, 14)).toBeGreaterThan(widthAt(flare, 9));
    expect(widthAt(flare, 14)).toBeGreaterThan(widthAt(skirt, 11));
    const covered = (data: Uint8ClampedArray) => [...Array(H).keys()].filter((y) => widthAt(data, y) > 0 && y >= 8).length;
    expect(covered(flare)).toBeGreaterThan(covered(skirt));
    const hemRow = [...Array(W).keys()].map((x) => px(flare, x, 13)[0]);
    expect(new Set(hemRow.filter((r) => r > 20)).size).toBeGreaterThan(2);
  });

  it("joins the legs into one skirt that flares out toward the hem", () => {
    const data = dressed({ bottom: "pinkskirt" });
    expect(px(data, 5, 10)).not.toEqual(LINE);
    expect(isSkin(px(data, 5, 10))).toBe(false);
    const alpha = (x: number, y: number) => data[(y * W + x) * 4 + 3];
    expect(alpha(0, 8)).toBe(0);
    expect(alpha(0, 13)).toBe(255);
    expect(isSkin(px(data, 3, 13))).toBe(false);
    expect(isSkin(px(data, 3, 15))).toBe(true);
    expect(isSkin(px(data, 3, 19))).toBe(true);
  });

  it("runs a dress over the waist line, but keeps it between a top and a skirt", () => {
    const dress = dressed({ outfit: "pinkdress" });
    for (const x of [3, 5, 8]) {
      expect(px(dress, x, 7)).not.toEqual(LINE);
      expect(isSkin(px(dress, x, 7))).toBe(false);
    }
    expect(px(dress, 3, 7)[0]).toBeGreaterThan(px(dress, 3, 7)[2]);
    expect(px(dressed({ bottom: "pinkskirt" }), 3, 7)).toEqual(LINE);
    expect(px(dressed({ bottom: "jeans" }), 3, 7)).toEqual(LINE);
  });

  // A plain dress with a ribbon tied in a bow, apart from what the store sells.
  const bowed = { ...lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })!, sleeves: "long" as const, neck: "v" as const, ribbon: [242, 245, 251] as [number, number, number], backBow: null };

  it("ties a ribbon across a dress's waist with a bow at the front, and none from the side", () => {
    const RIBBON = [242, 245, 251];
    const shaded = (f: number) => RIBBON.map((v) => Math.min(255, Math.round(v * f)));
    const front = body();
    dressBody(front, W, H, bowed, SKIN, SKIN_SHADE);
    for (const x of [2, 3, 9]) {
      expect(px(front, x, 6)).toEqual(RIBBON);
      expect(px(front, x, 7)).toEqual(shaded(0.8));
    }
    expect(px(front, 6, 6)).toEqual(shaded(0.6));
    expect(px(front, 4, 5)).toEqual(shaded(1.1));
    expect(px(front, 5, 8)).toEqual(shaded(0.75));

    const viewed = (view: "back" | "right") => {
      const data = body();
      dressBody(data, W, H, bowed, SKIN, SKIN_SHADE, view);
      return data;
    };
    expect(px(viewed("back"), 6, 6)).toEqual(RIBBON);
    expect(px(viewed("back"), 4, 5)).not.toEqual(shaded(1.1));
    expect(px(viewed("right"), 3, 6)).not.toEqual(RIBBON);
  });

  it("keeps the ribbon on the waist when the sweater's hem is a mid gray", () => {
    const withGrayHem = () => {
      const data = body();
      for (let x = 1; x <= 10; x++) data.set([102, 102, 102, 255], (6 * W + x) * 4);
      return data;
    };
    const ribboned = withGrayHem();
    dressBody(ribboned, W, H, bowed, SKIN, SKIN_SHADE);
    expect(px(ribboned, 3, 6)).toEqual([242, 245, 251]);
    expect(px(ribboned, 8, 6)).toEqual([242, 245, 251]);
    const plain = withGrayHem();
    const plainDress = { ...lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })!, sleeves: "long" as const, neck: "v" as const };
    dressBody(plain, W, H, plainDress, SKIN, SKIN_SHADE);
    for (const y of [6, 7]) expect(px(plain, 3, y)).toEqual([233, 138, 166]);
  });

  it("makes the pink dress a tank with no ribbon, and gives a ribbon to dresses only", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "pinkdress" })).toEqual(expect.objectContaining({ sleeves: "none", ribbon: null }));
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "dotdress" })?.ribbon).toEqual([242, 245, 251]);
    expect(OUTFITS.some((o) => o.key === "sundress")).toBe(false);
    for (const top of OUTFITS) if (!top.dress) expect(lookFor({ ...DEFAULT_AVATAR, outfit: top.key })?.ribbon ?? null).toBeNull();
    expect(px(dressed({ bottom: "pinkskirt" }), 3, 6)).toEqual(SHIRT);
  });

  it("gives the sailor dress a blue pleated skirt under its white top", () => {
    const dress = dressed({ outfit: "sailordress" });
    const row = [...Array(W).keys()].map((x) => px(dress, x, 10)).filter((c) => c[2] > c[0] + 60);
    expect(row.length).toBeGreaterThanOrEqual(6);
    expect(new Set(row.map(String)).size).toBeGreaterThanOrEqual(2);
    expect(px(dress, 5, 3)).toEqual([246, 247, 251]);
  });

  it("belts the polka dot dress in white with a square buckle over a full skirt and petticoat", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "dotdress" })).toEqual(
      expect.objectContaining({ sleeves: "none", neck: "sweetheart", buckle: true, full: true, petticoat: [253, 246, 230] }),
    );
    const dress = dressed({ outfit: "dotdress" });
    for (const x of [5, 6, 7]) for (const y of [6, 7]) expect(px(dress, x, y)).toEqual([47, 74, 134]);
    expect(px(dress, 4, 5)).toEqual([206, 208, 213]);
    expect(px(dress, 3, 6)).toEqual([242, 245, 251]);

    const skirt = dressed({ bottom: "pinkskirt" });
    const lastCloth = (data: Uint8ClampedArray) => [...Array(H).keys()].filter((y) => y >= 8 && y < 20 && !isSkin(px(data, 3, y))).pop()!;
    expect(lastCloth(dress)).toBeGreaterThan(lastCloth(skirt));
    expect(px(dress, 3, lastCloth(dress) - 1)).toEqual([233, 226, 212]);
    expect(px(dress, 0, 11)).not.toEqual([8, 7, 7]);
    expect(px(skirt, 0, 11)).toEqual([8, 7, 7]);
  });

  it("paints a pattern across the top and carries a dress pattern into the skirt", () => {
    const striped = dressed({ outfit: "stripes" });
    expect(px(striped, 4, 1)).not.toEqual(px(striped, 4, 3));
    expect(px(striped, 4, 1)).toEqual(px(striped, 4, 5));
    const bounds = { top: 0, bottom: 10, colTop: new Int16Array(20) };
    expect(patternAt("plain", 3, 3, bounds)).toBe(0);
    expect(patternAt("stripes", 3, 0, bounds)).toBe(1);
    expect(patternAt("stripes", 3, 2, bounds)).toBe(0);
    expect(patternAt("ringer", 3, 10, bounds)).toBe(1);
    expect(patternAt("plaid", 5, 5, bounds)).toBe(2);
    expect(patternAt("knit", 3, 10, bounds)).toBe(2);
  });

  it("checks bottoms against the catalog and the closet", () => {
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, bottom: "jeans" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, bottom: "kilt" })).toBe(false);
    expect(storedAvatar({ ...DEFAULT_AVATAR, bottom: "kilt" })?.bottom).toBe("pants");
    expect(unownedParts({ ...DEFAULT_AVATAR, bottom: "jeans" }, [])).toEqual(["bottom:jeans"]);
    expect(unownedParts({ ...DEFAULT_AVATAR, bottom: "jeans" }, ["bottom:jeans"])).toEqual([]);
  });
});

describe("hoodie", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const hoodie = lookFor({ ...DEFAULT_AVATAR, outfit: "hoodie" })!;
  const accent = hexToRgb(OUTFITS.find((o) => o.key === "hoodie")!.accent!);

  function frame(file: string) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray((y * width) * 4, (y * width + 64) * 4), y * 64 * 4);
    return out;
  }
  function dress(file: string, view: View, hood: boolean) {
    const data = frame(file);
    dressBody(data, 64, 100, { ...hoodie, hood }, SKIN, SKIN_SHADE, view);
    return data;
  }
  const changed = (file: string, view: View) => {
    const plain = dress(file, view, false);
    const hooded = dress(file, view, true);
    const at: number[] = [];
    for (let i = 0; i < 64 * 100; i++) if ([0, 1, 2, 3].some((k) => plain[i * 4 + k] !== hooded[i * 4 + k])) at.push(i);
    return { plain, hooded, at };
  };
  const hasColor = (data: Uint8ClampedArray, c: number[]) => {
    for (let i = 0; i < data.length; i += 4) if (data[i] === c[0] && data[i + 1] === c[1] && data[i + 2] === c[2]) return true;
    return false;
  };

  it("replaces the polka dot tank in the shop, and a saved polka dot tank falls back to the white top", () => {
    expect(OUTFITS.some((o) => o.key === "dots")).toBe(false);
    expect(storeEntry("outfit:hoodie")).toMatchObject({ label: "Hoodie", price: 200, rarity: "A" });
    expect(hoodie).toMatchObject({ hood: true, sleeves: "long", neck: "crew" });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "flannel" })!.hood).toBe(false);
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "dots" })?.outfit).toBe("dali");
  });

  it("draws a hood, drawstrings and a pocket from the front, only on the top", () => {
    const { plain, hooded, at } = changed("base.png", "front");
    expect(at.length).toBeGreaterThan(60);
    expect(hasColor(hooded, accent)).toBe(true);
    for (const i of at) {
      expect(plain[i * 4 + 3]).not.toBe(0);
      expect([plain[i * 4], plain[i * 4 + 1], plain[i * 4 + 2]]).not.toEqual(SKIN);
    }
  });

  it("folds the hood down the back with no drawstrings, and leaves the side view plain", () => {
    const back = changed("walk-up.png", "back");
    expect(back.at.length).toBeGreaterThan(40);
    expect(hasColor(back.hooded, accent)).toBe(false);
    expect(changed("walk-side.png", "right").at).toEqual([]);
  });
});

describe("blouse", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const blouse = lookFor({ ...DEFAULT_AVATAR, outfit: "blouse" })!;
  const top = OUTFITS.find((o) => o.key === "blouse")!;

  function dress(file: string, view: View, look = blouse) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, look, SKIN, SKIN_SHADE, view);
    return out;
  }
  const count = (data: Uint8ClampedArray, c: number[]) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === c[0] && data[i + 1] === c[1] && data[i + 2] === c[2]) n++;
    return n;
  };

  it("replaces the color block tee in the shop, and a saved color block tee falls back to the white top", () => {
    expect(OUTFITS.some((o) => o.key === "block")).toBe(false);
    expect(storeEntry("outfit:blouse")).toMatchObject({ label: "Blouse", price: 180, rarity: "A" });
    expect(blouse).toMatchObject({ sleeves: "short", neck: "crew", cuff: hexToRgb(top.cuff!), bow: hexToRgb(top.bow!) });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "red" })).toMatchObject({ cuff: null, bow: null });
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "block" })?.outfit).toBe("dali");
  });

  it("ties a bow under the collar from the front only", () => {
    const bow = hexToRgb(top.bow!);
    expect(count(dress("base.png", "front"), bow)).toBeGreaterThan(0);
    expect(count(dress("walk-up.png", "back"), bow)).toBe(0);
    expect(count(dress("base.png", "front", { ...blouse, bow: null }), bow)).toBe(0);
  });

  it("bands the end of each short sleeve, from every side", () => {
    const cuff = hexToRgb(top.cuff!);
    const plain = { ...blouse, collar: null };
    for (const [file, view] of [["base.png", "front"], ["walk-up.png", "back"], ["walk-side.png", "right"]] as const) {
      expect(count(dress(file, view, plain), cuff)).toBeGreaterThan(0);
      expect(count(dress(file, view, { ...plain, cuff: null }), cuff)).toBe(0);
    }
  });
});

describe("cargo jeans", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const cargo = lookFor({ ...DEFAULT_AVATAR, bottom: "cargo" })!;
  const flap = [0, 1, 2].map((k) => Math.min(255, Math.round(cargo.bottom![k] * 1.2)));

  function dress(file: string, view: View, details = cargo.details) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, { ...cargo, details }, SKIN, SKIN_SHADE, view);
    return out;
  }
  const flapRows = (data: Uint8ClampedArray) => {
    const rows = new Set<number>();
    for (let i = 0; i < 64 * 100; i++) if ([0, 1, 2].every((k) => data[i * 4 + k] === flap[k])) rows.add(Math.floor(i / 64));
    return [...rows];
  };

  it("is sold as a pair of pants with cargo pockets, a washed finish and a hem", () => {
    expect(storeEntry("bottom:cargo")).toMatchObject({ label: "Cargo jeans", price: 220, rarity: "A" });
    expect(cargo).toMatchObject({ cut: "pants", details: ["wash", "cargo", "cuffs"] });
  });

  it("sets one leg's pocket at the thigh and the other's at the knee, front and back", () => {
    for (const [file, view] of [["base.png", "front"], ["walk-up.png", "back"]] as const) {
      expect(flapRows(dress(file, view, ["cargo"]))).toHaveLength(2);
    }
    expect(flapRows(dress("walk-side.png", "right", ["cargo"]))).toHaveLength(1);
    expect(flapRows(dress("base.png", "front", []))).toEqual([]);
  });

  it("only touches the pants", () => {
    const plain = dress("base.png", "front", []);
    const worn = dress("base.png", "front");
    for (let i = 0; i < 64 * 100; i++) {
      if ([0, 1, 2, 3].every((k) => plain[i * 4 + k] === worn[i * 4 + k])) continue;
      const [r, g, b] = [plain[i * 4], plain[i * 4 + 1], plain[i * 4 + 2]];
      expect(plain[i * 4 + 3]).not.toBe(0);
      expect([r, g, b]).not.toEqual(SKIN);
      expect(Math.abs(r - cargo.bottom![0])).toBeLessThan(120);
    }
  });
});

describe("cargo joggers", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const joggers = lookFor({ ...DEFAULT_AVATAR, bottom: "joggers" })!;
  const CORD = [226, 226, 230];

  function dress(file: string, view: View, details = joggers.details) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, { ...joggers, details }, SKIN, SKIN_SHADE, view);
    return out;
  }
  const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    const rows = new Map<number, Set<string>>();
    for (let i = 0; i < 64 * 100; i++) {
      if ([0, 1, 2].every((k) => a[i * 4 + k] === b[i * 4 + k])) continue;
      const y = Math.floor(i / 64);
      rows.set(y, (rows.get(y) ?? new Set()).add(String([...b.slice(i * 4, i * 4 + 3)])));
    }
    return rows;
  };

  it("is sold as pants with cargo pockets, a drawstring waist and gathered ankles", () => {
    expect(storeEntry("bottom:joggers")).toMatchObject({ label: "Cargo joggers", rarity: "A" });
    expect(joggers).toMatchObject({ cut: "pants", details: ["cargo", "drawstring", "jogger"] });
  });

  it("ribs only the bottom of each leg, in alternating shades, leaving the crotch plain", () => {
    for (const [file, view] of [["base.png", "front"], ["walk-up.png", "back"]] as const) {
      const rows = changed(dress(file, view, []), dress(file, view, ["jogger"]));
      const ys = [...rows.keys()].sort((a, b) => a - b);
      const last = ys[ys.length - 1];
      expect(ys.length).toBeGreaterThanOrEqual(3);
      expect(last - ys[0]).toBeLessThanOrEqual(3);
      expect(rows.get(last)!.size).toBeGreaterThanOrEqual(2);
    }
  });

  it("darkens the waistband and hangs the cords at the front only", () => {
    const hasCord = (data: Uint8ClampedArray) => {
      const rows = new Set<number>();
      for (let i = 0; i < 64 * 100; i++) if (CORD.every((v, k) => data[i * 4 + k] === v)) rows.add(Math.floor(i / 64));
      return rows.size;
    };
    expect(hasCord(dress("base.png", "front", ["drawstring"]))).toBe(2);
    expect(hasCord(dress("walk-up.png", "back", ["drawstring"]))).toBe(0);
    expect(changed(dress("walk-up.png", "back", []), dress("walk-up.png", "back", ["drawstring"])).size).toBeGreaterThan(0);
  });
});

describe("denim jacket", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const jacket = lookFor({ ...DEFAULT_AVATAR, outfit: "denimjacket" })!;
  const entry = OUTFITS.find((o) => o.key === "denimjacket")!;
  const tee = hexToRgb(entry.color!);

  function dress(file: string, view: View, look = jacket) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, look, SKIN, SKIN_SHADE, view);
    return out;
  }
  const count = (data: Uint8ClampedArray, match: (c: number[]) => boolean) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] && match([data[i], data[i + 1], data[i + 2]])) n++;
    return n;
  };
  const isTee = (c: number[]) => c.every((v, k) => Math.abs(v - tee[k]) <= 3);
  const isDenim = (c: number[]) => c[2] > c[0] + 40;

  it("is sold as a long-sleeved top over a white tee with silver buttons", () => {
    expect(storeEntry("outfit:denimjacket")).toMatchObject({ label: "Denim jacket", price: 300, rarity: "A" });
    expect(jacket).toMatchObject({ jacket: hexToRgb(entry.jacket!), sleeves: "long", buttons: hexToRgb(entry.buttons!) });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "red" })!.jacket).toBeNull();
  });

  it("hangs open from the front to show the tee, with buttons down one side", () => {
    const front = dress("base.png", "front");
    expect(count(front, isTee)).toBeGreaterThan(20);
    const open = dress("base.png", "front", { ...jacket, jacket: null });
    expect(count(front, isDenim) - count(open, isDenim)).toBeGreaterThan(200);
    expect(count(front, (c) => c.every((v, k) => v === jacket.buttons![k]))).toBeGreaterThan(3);
  });

  it("covers the tee completely from the back and the side", () => {
    for (const [file, view] of [["walk-up.png", "back"], ["walk-side.png", "right"]] as const) {
      const worn = dress(file, view);
      expect(count(worn, isTee)).toBe(0);
      expect(count(worn, isDenim) - count(dress(file, view, { ...jacket, jacket: null }), isDenim)).toBeGreaterThan(100);
    }
  });
});

describe("maid dress", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const maid = lookFor({ ...DEFAULT_AVATAR, outfit: "maiddress" })!;
  const white = hexToRgb(OUTFITS.find((o) => o.key === "maiddress")!.apron!);

  function dress(file: string, view: View, look = maid) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, look, SKIN, SKIN_SHADE, view);
    return out;
  }
  const whiteRows = (data: Uint8ClampedArray) => {
    const rows = new Set<number>();
    for (let i = 0; i < 64 * 100; i++) if ([0, 1, 2].every((k) => data[i * 4 + k] === white[k])) rows.add(Math.floor(i / 64));
    return rows;
  };

  it("is sold as a full-skirted black dress with a white apron", () => {
    expect(storeEntry("outfit:maiddress")).toMatchObject({ label: "Maid dress", price: 800, rarity: "S" });
    expect(maid).toMatchObject({ dress: true, full: true, apron: white, collar: white, cuff: white, backBow: white });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "blackdress" })!.apron).toBeNull();
  });

  it("ties an apron over the chest and skirt from the front only", () => {
    const front = whiteRows(dress("base.png", "front"));
    const bare = whiteRows(dress("base.png", "front", { ...maid, apron: null }));
    expect(front.size - bare.size).toBeGreaterThan(10);
    const plainBack = whiteRows(dress("walk-up.png", "back", { ...maid, apron: null }));
    expect(whiteRows(dress("walk-up.png", "back"))).toEqual(plainBack);
  });
});

describe("shirtless tops", () => {
  const SKIN: [number, number, number] = [200, 150, 120];
  const SKIN_SHADE: [number, number, number] = [160, 120, 100];
  const BRA = [24, 23, 28];
  const BRA_SHINE = [46, 45, 54];
  const W = 32;
  const H = 30;

  // A torso from the shoulders (row 2) to the waist (row 25), tall like the real sprites.
  function wear(outfit: string, view: View = "front") {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 2; y <= 25; y++) for (let x = 3; x <= 28; x++) data.set([254, 253, 253, 255], (y * W + x) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit })!, SKIN, SKIN_SHADE, view);
    return data;
  }
  const px = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];

  it("shows the member's own skin with pecs and a six pack from the front, and a plain back", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "abs" })).toEqual(expect.objectContaining({ bare: "abs", top: null }));
    const front = wear("abs");
    for (let y = 2; y <= 25; y++) {
      for (let x = 3; x <= 28; x++) expect([SKIN, SKIN_SHADE]).toContainEqual(px(front, x, y));
    }
    expect(px(front, 4, 4)).toEqual(SKIN);
    for (const x of [13, 19]) expect(px(front, x, 12)).toEqual(SKIN_SHADE);
    expect(px(front, 22, 11)).toEqual(SKIN_SHADE);
    for (let y = 12; y <= 24; y++) expect(px(front, 16, y)).toEqual(SKIN_SHADE);
    for (const y of [17, 20, 23]) for (const x of [13, 15, 17, 19]) expect(px(front, x, y)).toEqual(SKIN_SHADE);
    expect(px(front, 14, 18)).toEqual(SKIN);
    const back = wear("abs", "back");
    for (const [x, y] of [[16, 17], [13, 20], [19, 12]]) expect(px(back, x, y)).toEqual(SKIN);
  });

  it("keeps the bra band off an arm held in front of the body from the side", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 2; y <= 25; y++) for (let x = 3; x <= 28; x++) data.set([254, 253, 253, 255], (y * W + x) * 4);
    for (let y = 8; y <= 20; y++) for (const x of [8, 20]) data.set([3, 4, 4, 255], (y * W + x) * 4);
    dressBody(data, W, H, lookFor({ ...DEFAULT_AVATAR, outfit: "bra" })!, SKIN, SKIN_SHADE, "right");
    for (const y of [10, 12]) {
      for (const x of [4, 7, 22, 27]) expect(px(data, x, y)).toEqual(BRA);
      for (const x of [9, 14, 19]) expect(px(data, x, y)).toEqual(SKIN);
      expect(px(data, 8, y)).toEqual([3, 4, 4]);
    }
  });

  it("adds a black bra across the chest with straps over the shoulders, keeping the abs below", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "bra" })).toEqual(expect.objectContaining({ bare: "bra", top: null }));
    for (const view of ["front", "back", "right"] as const) {
      const data = wear("bra", view);
      for (const x of [3, 16, 28]) {
        expect(px(data, x, 10)).toEqual(BRA);
        expect(px(data, x, 11)).toEqual(BRA_SHINE);
        expect(px(data, x, 12)).toEqual(BRA);
      }
      expect(px(data, 16, 13)).not.toEqual(BRA);
      const straps = view === "right" ? SKIN : BRA;
      for (const y of [2, 6, 9]) for (const x of [11, 21]) expect(px(data, x, y)).toEqual(straps);
      expect(px(data, 16, 7)).toEqual(SKIN);
      expect(px(data, 15, 20)).toEqual(view === "front" ? SKIN_SHADE : SKIN);
    }
  });
});

describe("training gi", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const entry = OUTFITS.find((o) => o.key === "gi")!;
  const gi = lookFor({ ...DEFAULT_AVATAR, outfit: "gi", bottom: "jeans" })!;
  const orange = hexToRgb(entry.gi!);
  const sash = hexToRgb(entry.sash!);

  function dress(file: string, view: View, look = gi) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    dressBody(out, 64, 100, look, SKIN, SKIN_SHADE, view);
    return out;
  }
  const count = (data: Uint8ClampedArray, match: (c: number[]) => boolean) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] && match([data[i], data[i + 1], data[i + 2]])) n++;
    return n;
  };
  const isOrange = (c: number[]) => c[0] > c[2] + 80 && c[1] > c[2] + 20;
  const isBlue = (c: number[]) => c[2] > c[0] + 60;

  it("is sold as a full outfit whose pants match the gi, whatever bottom was picked", () => {
    expect(storeEntry("outfit:gi")).toMatchObject({ label: "Training gi", price: 650, rarity: "S" });
    expect(gi).toMatchObject({ dress: false, cut: "pants", bottom: orange, gi: orange, sash, sleeves: "short", details: [] });
    expect(lookFor({ ...DEFAULT_AVATAR, outfit: "red" })).toMatchObject({ gi: null, sash: null });
  });

  it("wears the gi over a blue undershirt and ties a sash with tails at the front", () => {
    const front = dress("base.png", "front");
    expect(count(front, isOrange)).toBeGreaterThan(300);
    const noSash = dress("base.png", "front", { ...gi, sash: null });
    const tails = count(front, isBlue) - count(noSash, isBlue);
    expect(tails).toBeGreaterThan(20);
    const noV = dress("base.png", "front", { ...gi, gi: null });
    expect(count(noV, isOrange)).toBeLessThan(count(front, isOrange));
  });

  it("shows the undershirt's V only from the front, and the sash tails only from the front", () => {
    const front = dress("base.png", "front", { ...gi, sash: null });
    const back = dress("walk-up.png", "back", { ...gi, sash: null });
    expect(count(front, isBlue)).toBeGreaterThan(count(back, isBlue));
    const backTails = count(dress("walk-up.png", "back"), isBlue) - count(back, isBlue);
    const frontTails = count(dress("base.png", "front"), isBlue) - count(front, isBlue);
    expect(frontTails).toBeGreaterThan(backTails);
  });
});

describe("training gi from the side", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const gi = { ...lookFor({ ...DEFAULT_AVATAR, outfit: "gi" })!, sash: null, top: [0, 0, 255] as [number, number, number] };

  function patchIds(on: Uint8Array) {
    const id = new Int32Array(on.length).fill(-1);
    let next = 0;
    for (let start = 0; start < on.length; start++) {
      if (!on[start] || id[start] !== -1) continue;
      const stack = [start];
      id[start] = next;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % 64;
        for (const j of [x > 0 ? i - 1 : -1, x < 63 ? i + 1 : -1, i - 64, i + 64]) {
          if (j < 0 || j >= on.length || !on[j] || id[j] !== -1) continue;
          id[j] = next;
          stack.push(j);
        }
      }
      next++;
    }
    return id;
  }

  it.each(["walk-side.png", "sit-right.png"])("paints only the body, never an arm outlined across it, in every frame of %s", (file) => {
    const { width, data } = decodePng(file);
    for (let frame = 0; frame < width / 64; frame++) {
      const out = new Uint8ClampedArray(64 * 100 * 4);
      for (let y = 0; y < 100; y++) out.set(data.subarray((y * width + frame * 64) * 4, (y * width + frame * 64 + 64) * 4), y * 64 * 4);
      const plain = out.slice();
      dressBody(out, 64, 100, gi, SKIN, SKIN_SHADE, "right");
      dressBody(plain, 64, 100, { ...gi, gi: null }, SKIN, SKIN_SHADE, "right");
      const undershirt = new Uint8Array(64 * 100);
      for (let i = 0; i < 64 * 100; i++) if (plain[i * 4 + 3] && plain[i * 4 + 2] > plain[i * 4] + 60) undershirt[i] = 1;
      const ids = patchIds(undershirt);
      const painted = new Set<number>();
      for (let i = 0; i < 64 * 100; i++) if (undershirt[i] && [0, 1, 2].some((k) => out[i * 4 + k] !== plain[i * 4 + k])) painted.add(ids[i]);
      expect(painted.size, `frame ${frame}`).toBe(1);
    }
  });
});

describe("shoes", () => {
  const SKIN: [number, number, number] = [183, 181, 178];
  const SKIN_SHADE: [number, number, number] = [141, 136, 131];
  const SHOE_GRAYS = [[38, 47, 59], [47, 59, 73], [28, 35, 46]];

  function frame(file: string) {
    const { width, data } = decodePng(file);
    const out = new Uint8ClampedArray(64 * 100 * 4);
    for (let y = 0; y < 100; y++) out.set(data.subarray(y * width * 4, (y * width + 64) * 4), y * 64 * 4);
    return out;
  }
  const rows = (data: Uint8ClampedArray, match: (c: number[]) => boolean) => {
    const found = new Set<number>();
    for (let i = 0; i < 64 * 100; i++) if (data[i * 4 + 3] && match([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]])) found.add(Math.floor(i / 64));
    return [...found].sort((a, b) => a - b);
  };
  const is = (c: number[]) => (p: number[]) => p.every((v, k) => v === c[k]);
  const wear = (file: string, shoes: string, view: View = "front", bottom = "pants") => {
    const data = frame(file);
    const look = lookFor({ ...DEFAULT_AVATAR, shoes, bottom });
    if (look) dressBody(data, 64, 100, look, SKIN, SKIN_SHADE, view);
    return data;
  };

  it("sells every pair but the navy sneakers, and a saved pair no longer sold falls back to them", () => {
    expect(SHOES[0]).toMatchObject({ key: "sneakers", price: 0, color: null });
    expect(SHOES.filter((s) => s.price > 0).every((s) => storeEntry(`shoes:${s.key}`)?.kind === "shoes")).toBe(true);
    expect(unownedParts({ ...DEFAULT_AVATAR, shoes: "red" }, [])).toEqual(["shoes:red"]);
    expect(unownedParts({ ...DEFAULT_AVATAR, shoes: "sneakers" }, [])).toEqual([]);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, shoes: "clogs" })).toBe(false);
    expect(storedAvatar({ ...DEFAULT_AVATAR, shoes: "clogs" })?.shoes).toBe("sneakers");
  });

  it("leaves the default look untouched and recolors only the feet", () => {
    expect(lookFor({ ...DEFAULT_AVATAR, shoes: "sneakers" })).toBeNull();
    const plain = frame("base.png");
    const red = wear("base.png", "red");
    const changed = new Set<number>();
    for (let i = 0; i < 64 * 100; i++) if ([0, 1, 2].some((k) => plain[i * 4 + k] !== red[i * 4 + k])) changed.add(Math.floor(i / 64));
    expect(Math.min(...changed)).toBeGreaterThanOrEqual(55);
    expect(rows(plain, (c) => SHOE_GRAYS.some((g) => is(g)(c))).some((y) => y < 55)).toBe(true);
    expect(rows(red, (c) => SHOE_GRAYS.some((g) => is(g)(c))).every((y) => y < 55)).toBe(true);
  });

  it("gives sneakers a sole on the bottom row of each shoe", () => {
    const sole = hexToRgb(SHOES.find((s) => s.key === "red")!.sole!);
    const front = wear("base.png", "red");
    expect(rows(front, is(sole))).toEqual([76]);
    expect(rows(wear("base.png", "pinkflats"), is(sole))).toEqual([]);
  });

  it("runs boots up the leg over the pants, and stripes rainbow sneakers", () => {
    const boot = hexToRgb(SHOES.find((s) => s.key === "brownboots")!.color!);
    const near = (c: number[]) => c.every((v, k) => Math.abs(v - boot[k]) <= 60) && c[0] > c[2] + 30;
    const top = (shoes: string) => Math.min(...rows(wear("base.png", shoes, "front", "jeans"), near));
    expect(top("brownboots")).toBeLessThan(75);
    const colors = new Set<string>();
    const rainbow = wear("base.png", "rainbow");
    for (let i = 75 * 64; i < 76 * 64; i++) if (rainbow[i * 4 + 3]) colors.add(`${rainbow[i * 4]},${rainbow[i * 4 + 1]},${rainbow[i * 4 + 2]}`);
    expect(colors.size).toBeGreaterThan(4);
  });

  it.each(["walk-down.png", "walk-up.png", "walk-side.png", "sit-down.png", "sit-right.png", "dance.png"])("recolors the shoes in %s", (file) => {
    const before = rows(frame(file), (c) => SHOE_GRAYS.some((g) => is(g)(c))).filter((y) => y >= 55).length;
    const after = rows(wear(file, "red"), (c) => SHOE_GRAYS.some((g) => is(g)(c))).filter((y) => y >= 55).length;
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
  });
});

describe("sprite frame size", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubCanvases() {
    const canvases: { width: number; height: number; ctx: Record<string, unknown> }[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const ctx: Record<string, unknown> = {
          drawImage: vi.fn(),
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          putImageData: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          scale: () => {},
        };
        const canvas = { width: 0, height: 0, ctx, getContext: () => ctx, toDataURL: () => "data:image/png;base64,x" };
        canvases.push(canvas);
        return canvas;
      },
    });
    vi.stubGlobal(
      "Image",
      class {
        onload = () => {};
        set src(_: string) {
          queueMicrotask(() => this.onload());
        }
      },
    );
    return canvases;
  }

  it("builds every frame at strip size, 1/25 of the full sheet's pixels", async () => {
    stubCanvases();
    const sprites = await buildAvatarSprite(DEFAULT_AVATAR, {
      base: "base.png",
      walkDown: "walk-down.png",
      walkSide: "walk-side.png",
      walkUp: "walk-up.png",
      sit: { down: "d.png", up: "u.png", left: "l.png", right: "r.png" },
      dance: "dance.png",
      hairBack: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
      hairSide: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
      hair: Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, h.asset])),
    });
    const all = [sprites.frames, sprites.walkDown, sprites.walkSide, sprites.walkUp, sprites.dance!, ...Object.values(sprites.sit)].flat();
    expect(all.length).toBeGreaterThan(70);
    for (const frame of all) expect([frame.width, frame.height]).toEqual([64, 100]);
    expect(FRAME).toEqual({ width: 64, height: 100 });
  });

  it("crops the scene's view of a frame at the same place, in strip pixels", () => {
    expect(FRAME_VIEW).toEqual({ x: SPRITE_VIEW.x / 5, y: SPRITE_VIEW.y / 5, w: SPRITE_VIEW.w / 5, h: SPRITE_VIEW.h / 5 });
    for (const v of Object.values(FRAME_VIEW)) expect(Number.isInteger(v)).toBe(true);
  });

  it("scales a frame up to the full sheet size, unsmoothed, for dialogue portraits", () => {
    const canvases = stubCanvases();
    const frame = { width: 64, height: 100 } as HTMLCanvasElement;
    expect(framePortrait(frame)).toBe("data:image/png;base64,x");
    const [canvas] = canvases;
    expect([canvas.width, canvas.height]).toEqual([320, 500]);
    expect(canvas.ctx.imageSmoothingEnabled).toBe(false);
    expect(canvas.ctx.drawImage).toHaveBeenCalledWith(frame, 0, 0, 320, 500);
  });
});
