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
  type AvatarConfig,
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
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 0]);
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

    expect(frames).toHaveLength(6);
    const [, , , ...perFrame] = calls;
    expect(walkDown).toHaveLength(8);
    const idle = perFrame.slice(0, 6);
    const walk = perFrame.slice(6, 14);
    const side = perFrame.slice(14, 23);
    const up = perFrame.slice(23, 32);
    const sitting = perFrame.slice(32);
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
    expect(idle.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320]);
    expect(idle.map((d) => d[1][2])).toEqual([0, 5, 10, 5, 0, 0]);
    expect(walk.map((d) => d[0][1])).toEqual([0, 64, 128, 192, 256, 320, 384, 448]);
    expect(walk.map((d) => d[1][1])).toEqual([0, 0, 0, -5, -10, -10, -5, 0]);
    expect(walk.map((d) => d[1][2])).toEqual([5, 5, 0, 0, 5, 5, 0, 0]);
  });
});

describe("hexToRgb", () => {
  it("parses hex colors", () => {
    expect(hexToRgb("#ffffff")).toEqual([255, 255, 255]);
    expect(hexToRgb("#0a1b2c")).toEqual([10, 27, 44]);
  });
});
