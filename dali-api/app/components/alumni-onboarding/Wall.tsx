import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { cn } from "~/lib/cn";
import { AUTH_TILE_GRID, type AuthTile, type AuthTileMotif } from "~/components/auth/auth-tiles";
import { TileMotif } from "~/components/auth/AnimatedTileCluster";
import { WALL_FILL_ORDER, WALL_SIZE } from "~/alumni/lib/alumni-onboarding";

const pct = (n: number, of: number) => `${(n / of) * 100}%`;

export const WALL_STORAGE_KEY = "dali.alumni.wall";
const DROP_STAGGER_MS = 70;
export const WAVE_START_MS = 300;
export const WAVE_STEP_MS = 20;

type StoredWall = { placed: number; motifs: AuthTileMotif[] };

const EMPTY_WALL = "";

function readRaw(): string {
  try {
    return window.sessionStorage.getItem(WALL_STORAGE_KEY) ?? EMPTY_WALL;
  } catch {
    return EMPTY_WALL;
  }
}

function parseWall(raw: string): StoredWall {
  try {
    const v = JSON.parse(raw) as Partial<StoredWall>;
    return {
      placed: Math.min(Math.max(Number(v.placed) || 0, 0), WALL_SIZE),
      motifs: Array.isArray(v.motifs) ? v.motifs.slice(0, WALL_SIZE) : [],
    };
  } catch {
    return { placed: 0, motifs: [] };
  }
}

export function writeWall(next: Partial<StoredWall>) {
  try {
    const cur = parseWall(readRaw());
    window.sessionStorage.setItem(WALL_STORAGE_KEY, JSON.stringify({ ...cur, ...next }));
  } catch {
    // Storage can be blocked; the wall then only persists within a screen.
  }
}

export function clearWall() {
  try {
    window.sessionStorage.removeItem(WALL_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

const noopSubscribe = () => () => {};

const WAVE_ORDER = new Map(
  [...WALL_FILL_ORDER].sort((a, b) => a.col - b.col || a.row - b.row).map((t, i) => [t.id, i] as const),
);

export function BlockTile({
  tile,
  motif = tile.motif,
  className,
}: {
  tile: Pick<AuthTile, "bg" | "fg" | "motif">;
  motif?: AuthTile["motif"];
  className?: string;
}) {
  return (
    <div
      className={cn("relative h-full w-full", className)}
      style={{ backgroundColor: tile.bg, color: tile.fg, "--tile-bg": tile.bg } as CSSProperties}
    >
      <TileMotif motif={motif} />
    </div>
  );
}

/** The 8 by 4 wall. Tiles only ever get added: what an earlier screen placed stays, and only new ones drop in. */
export function BlockWall({ filled, wave = false }: { filled: number; wave?: boolean }) {
  const { columns, rows } = AUTH_TILE_GRID;
  const raw = useSyncExternalStore(noopSubscribe, readRaw, () => EMPTY_WALL);
  const stored = parseWall(raw);
  const count = Math.min(Math.max(filled, stored.placed), WALL_SIZE);
  const highest = useRef(count);
  const dropDelays = useRef(new Map<number, number>());
  if (count > highest.current) {
    for (let i = highest.current; i < count; i++) dropDelays.current.set(i, (i - highest.current) * DROP_STAGGER_MS);
    highest.current = count;
  }

  useEffect(() => {
    if (count > stored.placed) writeWall({ placed: count });
  }, [count, stored.placed]);

  return (
    <div className="flex flex-col gap-3.5">
      <div
        className="relative w-full max-w-[544px]"
        style={{ aspectRatio: `${columns} / ${rows}` }}
        role="img"
        aria-label="Profile progress"
      >
        {WALL_FILL_ORDER.map((tile, i) => {
          const placed = i < count;
          const dropDelay = placed ? dropDelays.current.get(i) : undefined;
          return (
            <div
              key={tile.id}
              data-placed={placed}
              data-wall-slot={i}
              className="absolute"
              style={{
                width: pct(1, columns),
                height: pct(1, rows),
                left: pct(tile.col, columns),
                top: pct(tile.row, rows),
              }}
            >
              {placed ? (
                <div
                  className={cn("h-full w-full", dropDelay !== undefined && "motion-safe:animate-auth-tile-drop")}
                  style={dropDelay !== undefined ? { animationDelay: `${dropDelay}ms` } : undefined}
                >
                  <div
                    data-wave={wave || undefined}
                    className={cn("h-full w-full", wave && "motion-safe:animate-auth-wave")}
                    style={wave ? { animationDelay: `${WAVE_START_MS + (WAVE_ORDER.get(tile.id) ?? 0) * WAVE_STEP_MS}ms` } : undefined}
                  >
                    <BlockTile tile={tile} motif={stored.motifs[i] ?? tile.motif} />
                  </div>
                </div>
              ) : (
                <div className="h-full w-full p-[7%]">
                  <div className="h-full w-full rounded-sm border-[1.5px] border-dashed border-os-container-hi" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
