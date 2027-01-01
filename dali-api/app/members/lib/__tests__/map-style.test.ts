import { describe, expect, it } from "vitest";
import type { StyleSpecification } from "maplibre-gl";
import { layerColors, themeMapStyle, toMapColor, type MapPalette } from "../map-style";

const PALETTE: MapPalette = {
  land: "land", water: "water", green: "green", built: "built", road: "road", roadTop: "roadTop",
  state: "state", country: "country", label: "label", strongLabel: "strongLabel", waterLabel: "waterLabel",
};
type Layer = StyleSpecification["layers"][number];
const layer = (id: string, type: string, source?: string, more: object = {}) =>
  ({ id, type, ...(source ? { source: "openmaptiles", "source-layer": source } : {}), ...more }) as Layer;

describe("toMapColor", () => {
  it("rewrites the color() form MapLibre can't read", () => {
    expect(toMapColor("color(srgb 1 0.5 0)")).toBe("rgb(255,128,0)");
    expect(toMapColor("color(srgb 0.0001 1e-7 1)")).toBe("rgb(0,0,255)");
  });
  it("leaves rgb alone", () => expect(toMapColor("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)"));
});

describe("layerColors", () => {
  it.each([
    [layer("background", "background"), { "background-color": "land" }],
    [layer("water", "fill", "water"), { "fill-color": "water" }],
    [layer("park", "fill", "park"), { "fill-color": "green" }],
    [layer("landcover_wood", "fill", "landcover"), { "fill-color": "green" }],
    [layer("landcover_glacier", "fill", "landcover"), { "fill-color": "land" }],
    [layer("landuse_residential", "fill", "landuse"), { "fill-color": "built" }],
    [layer("building", "fill", "building"), { "fill-color": "built", "fill-outline-color": "road" }],
    [layer("waterway", "line", "waterway"), { "line-color": "water" }],
    [layer("boundary_3", "line", "boundary"), { "line-color": "state" }],
    [layer("boundary_2", "line", "boundary"), { "line-color": "country" }],
    [layer("highway_major_casing", "line", "transportation"), { "line-color": "road" }],
    [layer("highway_major_inner", "line", "transportation"), { "line-color": "roadTop" }],
    [layer("label_city", "symbol", "place"), { "text-color": "strongLabel", "text-halo-color": "land" }],
    [layer("label_town", "symbol", "place"), { "text-color": "label", "text-halo-color": "land" }],
    [layer("water_name_point_label", "symbol", "water_name"), { "text-color": "waterLabel", "text-halo-color": "land" }],
    [layer("highway-shield-us-interstate", "symbol", "transportation_name"), {}],
    [layer("relief", "raster"), {}],
  ])("colors $id", (l, colors) => expect(layerColors(l, PALETTE)).toEqual(colors));
});

describe("themeMapStyle", () => {
  const themed = (l: Layer) => themeMapStyle({ version: 8, sources: {}, layers: [l] }, PALETTE).layers[0] as Layer & { minzoom?: number };

  it("keeps the rest of a layer's paint", () => {
    const l = layer("highway_minor", "line", "transportation", { paint: { "line-color": "old", "line-width": 2 } });
    expect(themed(l).paint).toEqual({ "line-color": "road", "line-width": 2 });
  });
  it("hides roads until zoom 8 without showing any sooner than before", () => {
    expect(themed(layer("highway_motorway_inner", "line", "transportation", { minzoom: 6 })).minzoom).toBe(8);
    expect(themed(layer("railway", "line", "transportation", { minzoom: 13 })).minzoom).toBe(13);
  });
  it("shows state borders from country zoom", () => {
    expect(themed(layer("boundary_3", "line", "boundary", { minzoom: 8 })).minzoom).toBe(3);
  });
  it("leaves other zoom ranges alone", () => {
    expect(themed(layer("building", "fill", "building", { minzoom: 12 })).minzoom).toBe(12);
    expect(themed(layer("water", "fill", "water"))).not.toHaveProperty("minzoom");
  });
});
