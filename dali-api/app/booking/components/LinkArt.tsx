import { linkArt, type ArtTile } from "~/booking/lib/link-art";

const PATHS = {
  square: (s: number) => <rect width={s} height={s} />,
  circle: (s: number) => <circle cx={s / 2} cy={s / 2} r={s / 2} />,
  quarter: (s: number) => <path d={`M0 0H${s}A${s} ${s} 0 0 1 0 ${s}Z`} />,
};

function Tile({ tile, cell }: { tile: ArtTile; cell: number }) {
  const turn = tile.rotation ? ` rotate(${tile.rotation} ${cell / 2} ${cell / 2})` : "";
  return (
    <g fill={tile.hex} transform={`translate(${tile.col * cell} ${tile.row * cell})${turn}`}>
      {PATHS[tile.shape](cell)}
    </g>
  );
}

export function LinkArtIcon({
  linkId,
  artSalt,
  size = 40,
  muted = false,
}: {
  linkId: string;
  artSalt?: string | null;
  size?: number;
  muted?: boolean;
}) {
  const cell = size / 2;
  const { icon } = linkArt(linkId, artSalt);
  return (
    <svg
      data-link-art
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden
      className={`shrink-0 rounded-md ${muted ? "opacity-40" : ""}`}
    >
      {icon.map((tile) => (
        <Tile key={`${tile.col},${tile.row}`} tile={tile} cell={cell} />
      ))}
    </svg>
  );
}

export function LinkArtPanel({ seed, cell = 56 }: { seed: string; cell?: number }) {
  const { panel } = linkArt(seed);
  const cols = Math.max(...panel.map((t) => t.col)) + 1;
  const rows = Math.max(...panel.map((t) => t.row)) + 1;
  return (
    <svg
      data-link-art-panel
      aria-hidden
      width={cols * cell}
      height={rows * cell}
      viewBox={`0 0 ${cols * cell} ${rows * cell}`}
      className="shrink-0"
    >
      {panel.map((tile) => (
        <Tile key={`${tile.col},${tile.row}`} tile={tile} cell={cell} />
      ))}
    </svg>
  );
}
