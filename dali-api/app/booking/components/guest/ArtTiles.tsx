import type { CSSProperties } from "react";
import { ART_CELL, type ArtTile } from "~/booking/lib/link-art";

const QUARTER_RADIUS: Record<number, keyof CSSProperties> = {
  0: "borderBottomRightRadius",
  90: "borderBottomLeftRadius",
  180: "borderTopLeftRadius",
  270: "borderTopRightRadius",
};

function tileStyle(tile: ArtTile, cell: number): CSSProperties {
  const style: CSSProperties = {
    position: "absolute",
    left: tile.col * cell,
    top: tile.row * cell,
    width: cell,
    height: cell,
    backgroundColor: tile.hex,
  };
  if (tile.shape === "circle") style.borderRadius = "50%";
  if (tile.shape === "quarter") (style as Record<string, unknown>)[QUARTER_RADIUS[tile.rotation]] = cell;
  return style;
}

export function ArtTiles({
  tiles,
  cols,
  rows,
  cell = ART_CELL,
  className,
}: {
  tiles: ArtTile[];
  cols: number;
  rows: number;
  cell?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-art-tiles={tiles.length}
      className={className}
      style={{ position: "relative", width: cols * cell, height: rows * cell, flexShrink: 0 }}
    >
      {tiles.map((tile) => (
        <div key={`${tile.col}-${tile.row}`} style={tileStyle(tile, cell)} />
      ))}
    </div>
  );
}
