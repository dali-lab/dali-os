import { Row, Tile } from "../parts";

function SearchArt() {
  return (
    <div data-empty-state-art="search" className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2" aria-hidden>
      <Row className="opacity-60" />
      <Row className="opacity-40" />
      <div className="absolute -bottom-3 -right-3 h-6 w-6 rounded-full border-2 border-os-accent-ink" />
      <div className="absolute -bottom-4 -right-4 h-2 w-0.5 -rotate-45 rounded-full bg-os-accent" />
    </div>
  );
}

function BarChartArt() {
  return (
    <Tile art="bar-chart">
      <svg viewBox="0 0 64 36" fill="none" className="h-9 w-16 text-os-container-hi">
        <path d="M4 2v30h58" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {[11, 23, 35, 47].map((x) => (
          <rect key={x} x={x} y="27" width="8" height="3" rx="1" className="fill-os-container" />
        ))}
        <path d="M11 18h44" className="stroke-os-accent" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 3" />
      </svg>
    </Tile>
  );
}

function RepeatLoopArt() {
  return (
    <Tile art="repeat-loop">
      <svg viewBox="0 0 38 38" fill="none" className="h-[38px] w-[38px] text-os-container-hi">
        <path d="M31 15a13 13 0 0 0-23-5M7 4v7h7M7 23a13 13 0 0 0 23 5M31 34v-7h-7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="19" cy="19" r="4.5" className="fill-os-accent stroke-os-accent" strokeWidth="1.8" />
      </svg>
    </Tile>
  );
}

function TogglesArt() {
  return (
    <Tile art="toggles" className="flex-col gap-[7px]">
      <div className="flex items-center gap-2">
        <div className="flex h-[11px] w-5 items-center rounded-md bg-os-container px-0.5">
          <div className="h-[7px] w-[7px] rounded-full bg-os-bg" />
        </div>
        <div className="h-1 w-[38px] rounded-[2px] bg-os-container" />
      </div>
      <div className="flex items-center gap-2">
        <div className="flex h-[11px] w-5 items-center justify-end rounded-md bg-os-accent px-0.5">
          <div className="h-[7px] w-[7px] rounded-full bg-os-bg" />
        </div>
        <div className="h-1 w-[30px] rounded-[2px] bg-os-container" />
      </div>
    </Tile>
  );
}

function SparkleMeterArt() {
  return (
    <Tile art="sparkle-meter" className="flex-col gap-[7px]">
      <svg viewBox="0 0 22 22" fill="none" className="h-[30px] w-[30px]">
        <path d="M11 1c.8 5 2 6.2 7 7-5 .8-6.2 2-7 7-.8-5-2-6.2-7-7 5-.8 6.2-2 7-7z" className="fill-os-accent stroke-os-accent" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M18 14c.3 2 .8 2.6 3 3-2.2.4-2.7 1-3 3-.3-2-.8-2.6-3-3 2.2-.4 2.7-1 3-3z" className="fill-os-container-hi" />
      </svg>
      <div className="h-1.5 w-[60px] rounded-[3px] bg-os-container" />
    </Tile>
  );
}

function ShieldCheckArt() {
  return (
    <Tile art="shield-check">
      <svg viewBox="0 0 32 38" fill="none" className="h-[38px] w-8 text-os-container-hi">
        <path d="M16 2l13 5v10c0 9-6 15-13 19C9 32 3 26 3 17V7z" fill="currentColor" />
        <path d="M10 18.5l4.2 4.2L22.5 14" className="stroke-os-accent" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Tile>
  );
}

export const dataArt = {
  search: SearchArt,
  "bar-chart": BarChartArt,
  "repeat-loop": RepeatLoopArt,
  toggles: TogglesArt,
  "sparkle-meter": SparkleMeterArt,
  "shield-check": ShieldCheckArt,
};
