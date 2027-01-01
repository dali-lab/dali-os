import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Minus, Plus } from "lucide-react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { initialsFromName } from "~/lib/display";
import {
  HOME_ZOOM,
  clearOfControls,
  clusterPlaces,
  edgePosition,
  mergeEdgePins,
  minZoomToFill,
  type CommunityPerson,
  type CommunityPlace,
  type EdgeSide,
  type EdgeView,
  type MapBounds,
} from "~/members/lib/community";
import { MAP_STYLE_URL, layerColors, readMapPalette, themeMapStyle } from "~/members/lib/map-style";
import { eventDateBlock } from "~/members/lib/community-view";
import type { CommunityEvent } from "~/members/lib/community.server";

export type MapPlace = CommunityPlace<CommunityPerson> & { faded?: boolean };
export type MapEvent = Pick<CommunityEvent, "id" | "source" | "title" | "startsAt" | "lat" | "lng">;

export function normalizeBounds(b: { south: number; west: number; north: number; east: number }): MapBounds {
  if (b.east - b.west >= 360) return { ...b, west: -180, east: 180 };
  const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  return { ...b, west: wrap(b.west), east: wrap(b.east) };
}

const isDark = () => !document.documentElement.classList.contains("light");

const FACE_CENTER = 17;
const EVENT_PIN = { width: 40, height: 44, lift: 22 };
const Z = { event: 1, place: 2, selectedPlace: 3, selectedEvent: 4, hover: 5 };
const CLUSTER_FIT_MAX_ZOOM = 10;

const INITIALS_CLASS =
  "flex items-center justify-center bg-[color-mix(in_srgb,var(--color-os-accent-ink)_14%,var(--color-os-raised))] text-xs font-bold text-os-accent-ink";

// Built as DOM nodes, not an HTML string, so a name or photo URL can never be read as markup.
function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function pinElement(cluster: MapPlace[], selected: boolean, dim: boolean): HTMLElement {
  const faded = cluster.every((p) => p.faded);
  const people = (faded ? cluster : cluster.filter((p) => !p.faded)).flatMap((p) => p.people);
  const root = node(
    "div",
    cn(
      "flex h-[34px] w-max cursor-pointer items-center gap-1.5 rounded-full border bg-popover p-[3px] pr-2.5 text-xs font-semibold text-foreground shadow",
      selected ? "border-os-accent-ink ring-1 ring-os-accent-ink" : "border-border",
    ),
  );
  root.dataset.faded = String(faded);
  root.style.cssText = `opacity:${faded ? 0.35 : dim ? 0.5 : 1};transition:transform var(--dur-press) var(--ease-os);transform-origin:${FACE_CENTER}px 50%`;

  const faces = node("div", "flex");
  people.slice(0, 3).forEach((a, i) => {
    const base = cn("size-[26px] flex-none rounded-full ring-2 ring-popover", i > 0 && "-ml-2");
    if (a.photoUrl) {
      const img = node("img", cn(base, "bg-muted object-cover"));
      img.src = a.photoUrl;
      img.alt = "";
      faces.append(img);
    } else {
      faces.append(node("span", cn(base, INITIALS_CLASS), initialsFromName(a.name)));
    }
  });

  const label = cluster.length > 1 ? `${people.length} people` : people.length > 1 ? cluster[0].label : people[0].name;
  root.append(faces, node("span", "whitespace-nowrap", label));
  if (cluster.length === 1 && people.length > 1) root.append(node("span", "text-os-muted", String(people.length)));
  return root;
}

function eventPinElement(e: MapEvent, tz: string, selected: boolean): HTMLElement {
  const { month, day } = eventDateBlock(e.startsAt, tz);
  const root = node(
    "div",
    cn(
      "h-11 w-10 cursor-pointer overflow-hidden rounded-os-item border bg-popover text-center font-bold leading-none text-foreground shadow hover:border-os-container-hi",
      selected ? "border-foreground ring-1 ring-foreground" : "border-border",
    ),
  );
  root.dataset.source = e.source;
  root.append(
    node("div", cn("py-0.5 text-xs leading-none text-navy-deep", e.source === "alumni" ? "bg-accent-yellow" : "bg-accent-pink"), month),
    node("div", "pt-1 text-lg leading-none", day),
  );
  return root;
}

const clusterSignature = (cluster: MapPlace[], selected: boolean, dim: boolean) =>
  JSON.stringify([
    selected,
    dim,
    cluster.map((p) => [p.lat, p.lng, p.label, Boolean(p.faded), p.people.length]),
    cluster.flatMap((p) => p.people.slice(0, 3)).slice(0, 3).map((a) => [a.name, a.photoUrl]),
  ]);

const eventSignature = (e: MapEvent, tz: string, selected: boolean) =>
  JSON.stringify([e.lat, e.lng, e.title, e.source, e.startsAt, tz, selected]);

type Pin = { marker: Marker; signature: string };

export function CommunityMap({
  places,
  events,
  tz,
  home,
  selectedKeys,
  selectedEventId,
  onSelect,
  onSelectEvent,
  onBoundsChange,
  fitRequest = null,
  dimPeople = false,
  className,
}: {
  places: MapPlace[];
  events: MapEvent[];
  tz: string;
  home: { lat: number; lng: number } | null;
  selectedKeys: string[] | null;
  selectedEventId: string | null;
  onSelect: (keys: string[] | null) => void;
  onSelectEvent: (id: string) => void;
  onBoundsChange: (bounds: MapBounds) => void;
  fitRequest?: { keys: string[]; id: number } | null;
  dimPeople?: boolean;
  className?: string;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<MapLibreMap | null>(null);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);
  const placePins = useRef(new Map<string, Pin>());
  const eventPins = useRef(new Map<string, Pin>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onSelectEventRef = useRef(onSelectEvent);
  onSelectEventRef.current = onSelectEvent;
  const onBoundsRef = useRef(onBoundsChange);
  onBoundsRef.current = onBoundsChange;
  const [edgeView, setEdgeView] = useState<EdgeView | null>(null);
  const viewSet = useRef(false);
  const zoomBucket = useRef(1);

  function sync<T>(
    pins: Map<string, Pin>,
    items: { key: string; item: T; lng: number; lat: number; signature: string }[],
    build: (item: T) => { element: HTMLElement; offset: [number, number]; z: number },
  ) {
    const L = lib.current;
    if (!L || !map.current) return;
    const seen = new Set<string>();
    for (const { key, item, lng, lat, signature } of items) {
      seen.add(key);
      const existing = pins.get(key);
      if (existing?.signature === signature) continue;
      existing?.marker.remove();
      const { element, offset, z } = build(item);
      const wrapper = document.createElement("div");
      wrapper.style.zIndex = String(z);
      wrapper.append(element);
      const marker = new L.Marker({ element: wrapper, anchor: "top-left", offset })
        .setLngLat([lng, lat])
        .addTo(map.current);
      pins.set(key, { marker, signature });
    }
    for (const [key, pin] of pins) {
      if (seen.has(key)) continue;
      pin.marker.remove();
      pins.delete(key);
    }
  }

  function draw() {
    const chosen = new Set(selectedKeys ?? []);
    const isSelected = (cluster: MapPlace[]) => cluster.every((p) => chosen.has(p.key));
    sync(
      placePins.current,
      clusterPlaces(places, zoomBucket.current).map((cluster) => ({
        key: cluster.map((p) => p.key).join("|"),
        item: cluster,
        lng: cluster[0].lng,
        lat: cluster[0].lat,
        signature: clusterSignature(cluster, isSelected(cluster), dimPeople),
      })),
      (cluster) => {
        const selected = isSelected(cluster);
        const element = pinElement(cluster, selected, dimPeople);
        element.title = cluster.map((p) => p.label).join(", ");
        const z = selected ? Z.selectedPlace : Z.place;
        element.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (selected) {
            onSelectRef.current(null);
            return;
          }
          onSelectRef.current(cluster.map((p) => p.key));
          if (cluster.length > 1) fitTo(cluster, CLUSTER_FIT_MAX_ZOOM);
        });
        element.addEventListener("mouseenter", () => {
          element.parentElement!.style.zIndex = String(Z.hover);
          element.style.transform = "scale(1.15)";
        });
        element.addEventListener("mouseleave", () => {
          element.parentElement!.style.zIndex = String(z);
          element.style.transform = "";
        });
        return { element, offset: [-FACE_CENTER, -FACE_CENTER], z };
      },
    );
    sync(
      eventPins.current,
      events.flatMap((e) =>
        e.lat == null || e.lng == null
          ? []
          : [{ key: e.id, item: e, lng: e.lng, lat: e.lat, signature: eventSignature(e, tz, e.id === selectedEventId) }],
      ),
      (e) => {
        const selected = e.id === selectedEventId;
        const element = eventPinElement(e, tz, selected);
        element.title = e.title;
        element.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectEventRef.current(e.id);
        });
        return {
          element,
          offset: [-EVENT_PIN.width / 2, -(EVENT_PIN.height + EVENT_PIN.lift)],
          z: selected ? Z.selectedEvent : Z.event,
        };
      },
    );
    setInitialView();
  }

  function fitTo(points: { lat: number; lng: number }[], maxZoom: number, instant = false) {
    const L = lib.current;
    if (!L || !map.current) return;
    const bounds = new L.LngLatBounds();
    for (const p of points) bounds.extend([p.lng, p.lat]);
    map.current.fitBounds(bounds, { padding: 48, maxZoom, duration: instant ? 0 : undefined });
  }

  function emitBounds() {
    const b = map.current?.getBounds();
    if (b) {
      onBoundsRef.current(
        normalizeBounds({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }),
      );
    }
  }

  function readEdgeView() {
    const m = map.current;
    const box = el.current;
    if (!m || !box) return;
    const b = m.getBounds();
    const c = m.getCenter();
    setEdgeView({
      center: { lat: c.lat, lng: c.lng },
      bounds: normalizeBounds({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }),
      width: box.clientWidth,
      height: box.clientHeight,
    });
  }

  // A fit against a 0-height container (the page can mount inside a hidden kept tab) computes a garbage zoom.
  function setInitialView() {
    if (viewSet.current || !map.current || !el.current || el.current.clientHeight === 0) return;
    viewSet.current = true;
    if (home) map.current.jumpTo({ center: [home.lng, home.lat], zoom: HOME_ZOOM });
    else if (places.length > 0) fitTo(places, 5, true);
    else map.current.jumpTo({ center: [0, 25], zoom: 1 });
  }
  const edgeRef = useRef(readEdgeView);
  edgeRef.current = readEdgeView;
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const emitRef = useRef(emitBounds);
  emitRef.current = emitBounds;
  const initialViewRef = useRef(setInitialView);
  initialViewRef.current = setInitialView;

  useEffect(() => {
    let cancelled = false;
    let themeObserver: MutationObserver | null = null;
    void import("maplibre-gl").then((L) => {
      if (cancelled || !el.current) return;
      lib.current = L;
      L.setWorkerUrl(workerUrl);
      let dark = isDark();
      const m = new L.Map({
        container: el.current,
        center: [0, 25],
        zoom: 1,
        minZoom: minZoomToFill(el.current.clientHeight),
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
        attributionControl: { compact: true },
      });
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      m.on("resize", () => m.setMinZoom(minZoomToFill(m.getContainer().clientHeight)));
      let styleReady = false;
      const repaint = () => {
        const palette = readMapPalette(m.getContainer());
        for (const layer of m.getStyle().layers) {
          for (const [name, color] of Object.entries(layerColors(layer, palette))) {
            m.setPaintProperty(layer.id, name as keyof ReturnType<typeof layerColors>, color);
          }
        }
      };
      let paintedDark = dark;
      m.on("style.load", () => {
        styleReady = true;
        if (paintedDark !== dark) repaint();
      });
      m.setStyle(MAP_STYLE_URL, {
        transformStyle: (_previous, next) => {
          paintedDark = dark;
          return themeMapStyle(next, readMapPalette(m.getContainer()));
        },
      });
      let frame = 0;
      const scheduleEdges = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => edgeRef.current());
      };
      m.on("move", scheduleEdges);
      m.on("resize", scheduleEdges);
      m.on("moveend", () => emitRef.current());
      m.on("zoomend", () => {
        const bucket = Math.floor(m.getZoom());
        if (bucket === zoomBucket.current) return;
        zoomBucket.current = bucket;
        drawRef.current();
      });
      map.current = m;
      themeObserver = new MutationObserver(() => {
        if (isDark() === dark) return;
        dark = isDark();
        if (styleReady) repaint();
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      drawRef.current();
      emitRef.current();
      edgeRef.current();
    });
    // The map can mount at 0×0 in a hidden kept tab; the first view waits until it has a size.
    const ro = new ResizeObserver(() => {
      if (!el.current || el.current.clientHeight === 0) return;
      initialViewRef.current();
    });
    if (el.current) ro.observe(el.current);
    return () => {
      cancelled = true;
      ro.disconnect();
      themeObserver?.disconnect();
      placePins.current.clear();
      eventPins.current.clear();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, events, tz, selectedKeys, selectedEventId, dimPeople]);

  useEffect(() => {
    if (!fitRequest) return;
    const wanted = new Set(fitRequest.keys);
    const points = places.filter((p) => wanted.has(p.key));
    if (points.length > 0) fitTo(points, CLUSTER_FIT_MAX_ZOOM);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitRequest?.id]);

  const edgePins = useMemo(() => {
    if (!edgeView) return [];
    return mergeEdgePins(
      places.flatMap((p) => {
        if (p.faded) return [];
        const pos = edgePosition(edgeView, p, EDGE_INSET);
        return pos ? [{ ...clearOfControls(pos, edgeView), key: p.key, label: p.label, count: p.people.length }] : [];
      }),
    );
  }, [places, edgeView]);

  function pickEdge(keys: string[]) {
    onSelectRef.current(keys);
    fitTo(places.filter((p) => keys.includes(p.key)), CLUSTER_FIT_MAX_ZOOM);
  }

  return (
    <div className={cn("relative", className)}>
      <div ref={el} className="community-map isolate h-full w-full" role="application" aria-label="Map of alumni and events" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {edgePins.map((pin) => (
          <EdgePinButton key={pin.keys.join("|")} pin={pin} mapWidth={edgeView?.width ?? 0} dim={dimPeople} onPick={() => pickEdge(pin.keys)} />
        ))}
      </div>
      <div className="absolute bottom-3 left-3 flex flex-col max-sm:bottom-12 rounded-os-item border border-border bg-popover p-0.5 shadow">
        <IconButton icon={Plus} label="Zoom in" tooltipSide="top" onClick={() => map.current?.zoomIn()} />
        <IconButton icon={Minus} label="Zoom out" tooltipSide="top" onClick={() => map.current?.zoomOut()} />
      </div>
    </div>
  );
}

const EDGE_INSET = 26;
const EDGE_GAP = 12;
const EDGE_CHEVRON = { left: ChevronLeft, right: ChevronRight, top: ChevronUp, bottom: ChevronDown } as const;

/** Keeps the pill inside the map: side pins hang off their edge, top and bottom ones slide with x. */
function edgePillPosition(pin: { x: number; y: number; side: EdgeSide }, mapWidth: number) {
  if (pin.side === "left") return { left: EDGE_GAP, top: pin.y, transform: "translateY(-50%)" };
  if (pin.side === "right") return { right: EDGE_GAP, top: pin.y, transform: "translateY(-50%)" };
  return { left: pin.x, top: pin.y, transform: `translate(${mapWidth ? (-100 * pin.x) / mapWidth : -50}%, -50%)` };
}

function EdgePinButton({
  pin,
  mapWidth,
  dim,
  onPick,
}: {
  pin: ReturnType<typeof mergeEdgePins>[number];
  mapWidth: number;
  dim: boolean;
  onPick: () => void;
}) {
  const Chevron = EDGE_CHEVRON[pin.side];
  return (
    <button
      type="button"
      data-edge-pin={pin.side}
      aria-label={`${pin.label}, ${pin.count} ${pin.count === 1 ? "person" : "people"}, outside the view`}
      onClick={onPick}
      style={{ ...edgePillPosition(pin, mapWidth), opacity: dim ? 0.5 : 1 }}
      className={cn(
        "pointer-events-auto absolute flex h-7 items-center gap-1.5 rounded-full border border-border bg-popover px-2 text-xs font-semibold text-foreground shadow hover:border-os-container-hi",
        pin.side === "right" && "flex-row-reverse",
      )}
    >
      <Chevron className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="max-w-[120px] truncate">{pin.label}</span>
        <span className="text-os-muted">{pin.count}</span>
      </span>
    </button>
  );
}
