import { CheckGlyph, IconBadge, PlusBadge, Row, Tile } from "../parts";

const COLUMN_BARS = ["bg-[var(--os-status-todo-edge)]", "bg-[var(--os-status-progress-edge)]", "bg-[var(--os-status-done-edge)]"];

function DefaultArt() {
  return (
    <div
      data-empty-state-art
      className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2"
      aria-hidden
    >
      <Row className="opacity-60" />
      <Row className="opacity-40" width="w-8" />
      <PlusBadge className="-bottom-2 left-1/2 -translate-x-1/2" />
    </div>
  );
}

function ColumnsArt() {
  return (
    <div data-empty-state-art="columns" className="relative flex h-14 w-28 gap-1.5" aria-hidden>
      {COLUMN_BARS.map((bar, i) => (
        <div key={bar} className="flex flex-1 flex-col gap-1.5 rounded-md border-2 border-dashed border-os-container-hi p-1.5">
          <div className={`h-1 w-4 rounded-full ${bar}`} />
          <div className="h-1.5 rounded-[2px] bg-os-container opacity-60" />
          {i !== 1 && <div className="h-1.5 rounded-[2px] bg-os-container opacity-40" />}
        </div>
      ))}
      <PlusBadge className="-bottom-2 -right-2" />
    </div>
  );
}

function Briefcase({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 36 28" fill="none" className={`text-os-container-hi ${className}`}>
      <path d="M12 6V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" stroke="currentColor" strokeWidth="3" />
      <rect x="1" y="6" width="34" height="21" rx="4" fill="currentColor" />
      <rect x="1" y="14" width="34" height="2" className="fill-os-bg" opacity="0.6" />
      <rect x="15" y="12" width="6" height="6" rx="1.5" className="fill-os-accent" />
    </svg>
  );
}

function Cup({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 42 38" fill="none" className={`text-os-container-hi ${className}`}>
      <path d="M13 2v9M19 0v11M25 2v9" strokeWidth="2.5" strokeLinecap="round" className="stroke-os-accent" />
      <path d="M2 16h28v10a10 10 0 0 1-10 10h-8A10 10 0 0 1 2 26V16z" fill="currentColor" />
      <path d="M30 20h3a5 5 0 0 1 0 10h-4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function OpportunityArt({ art }: { art: "job" | "coffee" | "job-coffee" }) {
  return (
    <div
      data-empty-state-art={art}
      className={`flex h-14 items-center justify-center gap-2.5 rounded-lg border-2 border-dashed border-os-container-hi ${art === "job-coffee" ? "w-28" : "w-24"}`}
      aria-hidden
    >
      {art === "job" && <Briefcase className="h-7 w-9" />}
      {art === "coffee" && <Cup className="ml-2 h-[34px] w-[38px]" />}
      {art === "job-coffee" && (
        <>
          <Briefcase className="h-[23px] w-[30px]" />
          <Cup className="h-[27px] w-[30px]" />
        </>
      )}
    </div>
  );
}

function CardGridArt() {
  return (
    <Tile art="card-grid" wide className="gap-1.5">
      <div className="flex h-8 w-[26px] flex-col justify-end gap-[3px] rounded bg-os-container p-1">
        <div className="h-[3px] w-3 rounded-[2px] bg-os-container-hi" />
        <div className="h-[3px] w-4 rounded-[2px] bg-os-container-hi" />
      </div>
      <div className="flex h-8 w-[26px] flex-col justify-end gap-[3px] rounded bg-os-container p-1 opacity-60">
        <div className="h-[3px] w-3 rounded-[2px] bg-os-container-hi" />
        <div className="h-[3px] w-4 rounded-[2px] bg-os-container-hi" />
      </div>
      <div className="h-8 w-[26px] rounded border-2 border-dashed border-os-container" />
      <IconBadge
        icon={
          <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
            <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        }
      />
    </Tile>
  );
}

function CheckRow({ box, width, className = "" }: { box: string; width: string; className?: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <div className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${box}`} />
      <div className={`h-1 rounded-full bg-os-container ${width}`} />
    </div>
  );
}

function CheckboxesArt() {
  return (
    <Tile art="checkboxes" className="flex-col items-stretch justify-center gap-1.5 px-3.5">
      <CheckRow box="border-2 border-os-accent-ink" width="w-11" />
      <CheckRow box="border-2 border-os-container-hi" width="w-[34px]" className="opacity-60" />
      <CheckRow box="border-2 border-os-container-hi" width="w-10" className="opacity-40" />
    </Tile>
  );
}

function FlagsLineArt() {
  return (
    <Tile art="flags-line" wide>
      <svg viewBox="0 0 84 36" width="84" height="36" fill="none">
        <path d="M4 30h76" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="16" cy="30" r="3.5" className="fill-os-container-hi" />
        <circle cx="68" cy="30" r="3.5" className="fill-os-bg stroke-os-container-hi" strokeWidth="2" strokeDasharray="2 2" />
        <path d="M42 30V5" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M43 5h16l-4 5 4 5H43z" className="fill-os-accent" />
        <circle cx="42" cy="30" r="3.5" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

function AllTickedArt() {
  return (
    <Tile art="all-ticked" className="flex-col items-stretch justify-center gap-1.5 px-3.5">
      {["w-11", "w-[34px]", "w-10"].map((width) => (
        <div key={width} className="flex items-center gap-1.5">
          <div className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-[3px] bg-os-accent text-os-on-accent">
            <CheckGlyph className="h-2 w-2" />
          </div>
          <div className={`h-1 rounded-full bg-os-container ${width}`} />
        </div>
      ))}
    </Tile>
  );
}

function PathFlagArt() {
  return (
    <Tile art="path-flag">
      <svg viewBox="0 0 76 40" width="76" height="40" fill="none">
        <circle cx="8" cy="32" r="4.5" className="fill-os-container-hi" />
        <path d="M14 32c10 0 10-14 22-14s12 10 22 10" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 5" />
        <path d="M62 30V6" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M63 6h11l-3 5 3 5H63z" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

function EaselArt() {
  return (
    <Tile art="easel">
      <svg viewBox="0 0 56 40" width="56" height="40" fill="none">
        <rect x="3" y="2" width="50" height="28" rx="3" className="fill-os-container-hi" />
        <rect x="7" y="6" width="42" height="20" rx="1.5" className="fill-os-card" />
        <path d="M12 13c3-3 5 3 8 0s5 3 8 0" className="stroke-os-accent" strokeWidth="2" strokeLinecap="round" />
        <path d="M14 30l-4 9M42 30l4 9" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="36" y="27" width="10" height="3" rx="1.5" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

export const workArt = {
  default: DefaultArt,
  columns: ColumnsArt,
  job: () => <OpportunityArt art="job" />,
  coffee: () => <OpportunityArt art="coffee" />,
  "job-coffee": () => <OpportunityArt art="job-coffee" />,
  "card-grid": CardGridArt,
  checkboxes: CheckboxesArt,
  "flags-line": FlagsLineArt,
  "all-ticked": AllTickedArt,
  "path-flag": PathFlagArt,
  easel: EaselArt,
};
