import type { CollisionDetection, UniqueIdentifier } from "@dnd-kit/core";
import { closestCenter, pointerWithin } from "@dnd-kit/core";
import { movePage, moveSlot, reorderModule, type ModuleSlot } from "~/journeys/lib/journey-edit";
import type { Journey } from "~/journeys/lib/types";

export type DndRef =
  | { kind: "module"; moduleId: string }
  | { kind: "page"; pageId: string }
  | { kind: "slot"; slot: ModuleSlot; moduleId: string }
  | { kind: "zone"; zone: "content" | "assignments"; moduleId: string };

const SLOTS: ModuleSlot[] = ["slides", "lab", "quiz"];

export const dndId = {
  module: (moduleId: string) => `module:${moduleId}`,
  page: (pageId: string) => `page:${pageId}`,
  slot: (slot: ModuleSlot, moduleId: string) => `slot:${slot}:${moduleId}`,
  zone: (zone: "content" | "assignments", moduleId: string) => `zone:${zone}:${moduleId}`,
};

export function parseDndId(id: UniqueIdentifier | null | undefined): DndRef | null {
  if (id == null) return null;
  const s = String(id);
  const [kind, ...rest] = s.split(":");
  if (kind === "module" && rest.length >= 1) return { kind, moduleId: rest.join(":") };
  if (kind === "page" && rest.length >= 1) return { kind, pageId: rest.join(":") };
  if (kind === "slot" && rest.length >= 2 && SLOTS.includes(rest[0] as ModuleSlot)) {
    return { kind, slot: rest[0] as ModuleSlot, moduleId: rest.slice(1).join(":") };
  }
  if (kind === "zone" && rest.length >= 2 && (rest[0] === "content" || rest[0] === "assignments")) {
    return { kind, zone: rest[0], moduleId: rest.slice(1).join(":") };
  }
  return null;
}

export function moduleOf(journey: Pick<Journey, "modules">, ref: DndRef | null): string | null {
  if (!ref) return null;
  if (ref.kind === "page") return journey.modules.find((m) => m.pages.some((p) => p.id === ref.pageId))?.id ?? null;
  return journey.modules.some((m) => m.id === ref.moduleId) ? ref.moduleId : null;
}

export function applyDrop<J extends Pick<Journey, "modules">>(journey: J, activeId: UniqueIdentifier, overId: UniqueIdentifier | null): J {
  const active = parseDndId(activeId);
  const over = parseDndId(overId);
  const target = moduleOf(journey, over);
  if (!active || !over || !target) return journey;

  if (active.kind === "module") {
    return reorderModule(journey, active.moduleId, journey.modules.findIndex((m) => m.id === target));
  }
  if (active.kind === "page") {
    const pages = journey.modules.find((m) => m.id === target)!.pages;
    const index = over.kind === "page" ? pages.findIndex((p) => p.id === over.pageId) : pages.length;
    return movePage(journey, active.pageId, target, index);
  }
  if (active.kind === "slot") return moveSlot(journey, active.slot, active.moduleId, target);
  return journey;
}

/** Modules only collide with modules; pages and slots land on the innermost zone under the pointer. */
export const moduleListCollision: CollisionDetection = (args) => {
  const isModule = (id: UniqueIdentifier) => String(id).startsWith("module:");
  if (isModule(args.active.id)) {
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => isModule(c.id)) });
  }
  const within = pointerWithin(args);
  const rows = within.filter((c) => !isModule(c.id) && !String(c.id).startsWith("zone:"));
  if (rows.length > 0) return rows;
  const zones = within.filter((c) => String(c.id).startsWith("zone:"));
  if (zones.length > 0) return zones;
  if (within.length > 0) return within;
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => !isModule(c.id)) });
};
