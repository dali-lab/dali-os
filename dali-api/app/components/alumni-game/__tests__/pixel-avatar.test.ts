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
  IDLE_FRAME_MS,
  IDLE_HEAD_DIPS,
  OUTFITS,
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
  danceFrameIndex,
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
    expect(satDown.map((d) => d[1][2])).toEqual([0, 0, 0, 20, 65, 65, 65, 65, 65]);
    expect(satUp.map((d) => d[1][2])).toEqual([-5, 25, 65, 85, 85, 85, 85, 85, 85]);
    expect(satRight.map((d) => d[1][1])).toEqual([0, 0, 0, -5, -25, -40, -45, -45, -45]);
    // Mirrored hair is drawn at the negated offset.
    expect(satLeft.map((d) => Number(d[1][1]) + 0)).toEqual([-5, 0, 5, 5, 5, -5, -5, -5, -5]);
    expect(walkUp).toHaveLength(9);
    expect(up.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(up.map((d) => d[1][1])).toEqual([0, 0, 0, 0, -5, -5, -5, -5, 0]);
    expect(up.map((d) => d[1][2])).toEqual([-5, -5, 0, 5, 0, -5, 0, 5, 0]);
    expect(walkSide).toHaveLength(9);
    expect(side.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(side.map((d) => d[1][2])).toEqual([0, 0, 5, 5, 0, 0, 0, 5, 5]);
    expect(idle.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
    expect(idle.map((d) => d[1][2])).toEqual([0, 0, 5, 15, 15, 5, 0, 0, 0]);
    expect(walk.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448]);
    expect(walk.map((d) => d[1][1])).toEqual([0, 0, 0, -5, -10, -10, -5, 0]);
    expect(walk.map((d) => d[1][2])).toEqual([5, 5, 0, 0, 5, 5, 0, 0]);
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

  function stubCanvas() {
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
    expect(dance.map((d) => [d[1][1], d[1][2]])).toEqual(DANCE_HAIR.map(([x, y]) => [x * 5, y * 5]));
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
  it("sells only priced parts, each with a unique id and a few coins", () => {
    const ids = STORE.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of STORE) {
      expect(e.price).toBeGreaterThan(0);
      expect(e.price).toBeLessThanOrEqual(30);
    }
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

  it("looks up store ids and nothing else", () => {
    expect(storeEntry("item:glasses")?.price).toBe(10);
    expect(storeEntry("glasses")).toBeNull();
    expect(storeEntry(undefined)).toBeNull();
  });

  it("lists the worn parts that still need buying", () => {
    const look = { ...DEFAULT_AVATAR, outfit: "dali", item: "glasses" };
    expect(unownedParts(DEFAULT_AVATAR, [])).toEqual([]);
    expect(unownedParts(look, [])).toEqual(["item:glasses"]);
    expect(unownedParts(look, ["item:glasses"])).toEqual([]);
    expect(unownedParts({ skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob" }, [])).toEqual([]);
  });

  it("accepts saved looks with or without an outfit and item", () => {
    expect(isAvatarConfig({ skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, outfit: "dali", item: "blush" })).toBe(true);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, outfit: "navy" })).toBe(false);
    expect(isAvatarConfig({ ...DEFAULT_AVATAR, item: "crown" })).toBe(false);
  });

  it("only sells the white DALI sweatshirt as a top", () => {
    expect(OUTFITS.map((o) => o.key)).toEqual(["dali"]);
  });

  it("puts a saved avatar in a top that's no longer sold back in the DALI sweatshirt", () => {
    expect(storedAvatar({ ...DEFAULT_AVATAR, outfit: "navy", item: "glasses" })).toEqual({ ...DEFAULT_AVATAR, outfit: "dali", item: "glasses" });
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
