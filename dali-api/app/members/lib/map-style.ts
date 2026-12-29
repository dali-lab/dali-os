import type { StyleSpecification } from "maplibre-gl";
import { MAP_TILES_ORIGIN } from "./community";

export const MAP_STYLE_URL = `${MAP_TILES_ORIGIN}/styles/positron`;

const LAND = "color-mix(in srgb, var(--color-os-card) 85%, var(--color-os-bg))";
const landWith = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, ${LAND})`;

const MAP_COLORS = {
  land: LAND,
  water: "color-mix(in srgb, var(--color-os-accent-ink) 7%, var(--color-os-well))",
  green: landWith("var(--color-os-accent-ink)", 6),
  built: landWith("var(--color-os-container)", 35),
  road: landWith("var(--color-os-container)", 65),
  roadTop: "var(--color-os-card)",
  state: "var(--color-os-container-hi)",
  country: "var(--color-os-field-edge)",
  label: "var(--color-os-muted)",
  strongLabel: "var(--color-os-grey)",
  waterLabel: "var(--color-os-accent-ink)",
} as const;

export type MapPalette = Record<keyof typeof MAP_COLORS, string>;

/** MapLibre reads rgb() but not the color(srgb …) a browser computes for color-mix(). */
export function toMapColor(computed: string): string {
  const srgb = computed.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/);
  return srgb ? `rgb(${srgb.slice(1).map((c) => Math.round(Number(c) * 255)).join(",")})` : computed;
}

export function readMapPalette(within: HTMLElement): MapPalette {
  const probe = document.createElement("span");
  probe.hidden = true;
  within.append(probe);
  const read = (css: string) => {
    probe.style.color = css;
    return toMapColor(getComputedStyle(probe).color);
  };
  const palette = Object.fromEntries(Object.entries(MAP_COLORS).map(([name, css]) => [name, read(css)])) as MapPalette;
  probe.remove();
  return palette;
}

type MapLayer = StyleSpecification["layers"][number];
type PaintColors = Partial<Record<"background-color" | "fill-color" | "fill-outline-color" | "line-color" | "text-color" | "text-halo-color", string>>;

const sourceOf = (layer: MapLayer) => ("source-layer" in layer ? layer["source-layer"] : undefined);

export function layerColors(layer: MapLayer, c: MapPalette): PaintColors {
  const source = sourceOf(layer);
  switch (layer.type) {
    case "background":
      return { "background-color": c.land };
    case "fill":
      if (source === "water") return { "fill-color": c.water };
      if (source === "park" || layer.id === "landcover_wood") return { "fill-color": c.green };
      if (source === "building") return { "fill-color": c.built, "fill-outline-color": c.road };
      if (source === "landuse") return { "fill-color": c.built };
      return { "fill-color": c.land };
    case "line":
      if (source === "waterway") return { "line-color": c.water };
      if (source === "boundary") return { "line-color": layer.id === "boundary_3" ? c.state : c.country };
      return { "line-color": /inner|dashline|runway$/.test(layer.id) ? c.roadTop : c.road };
    case "symbol":
      if (layer.id.includes("shield")) return {};
      return {
        "text-color": source?.startsWith("water") ? c.waterLabel : /^label_(city|state|country)/.test(layer.id) ? c.strongLabel : c.label,
        "text-halo-color": c.land,
      };
    default:
      return {};
  }
}

const STATE_BORDER_MIN_ZOOM = 3;
const ROAD_MIN_ZOOM = 8;

function minZoom(layer: MapLayer): number | undefined {
  if (layer.id === "boundary_3") return STATE_BORDER_MIN_ZOOM;
  if (sourceOf(layer) === "transportation") return Math.max(layer.minzoom ?? 0, ROAD_MIN_ZOOM);
  return layer.minzoom;
}

export function themeMapStyle(style: StyleSpecification, palette: MapPalette): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const minzoom = minZoom(layer);
      return {
        ...layer,
        ...(minzoom == null ? {} : { minzoom }),
        paint: { ...layer.paint, ...layerColors(layer, palette) },
      } as MapLayer;
    }),
  };
}
