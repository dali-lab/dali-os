import { Tile } from "../parts";

function TimelineBarsArt() {
  return (
    <Tile art="timeline-bars" wide className="flex-col items-stretch justify-center gap-[5px] px-3">
      <div className="flex">
        <div className="h-2 w-11 rounded-[3px] bg-os-accent" />
      </div>
      <div className="flex pl-5">
        <div className="h-2 w-[50px] rounded-[3px] bg-os-container" />
      </div>
      <div className="flex pl-[38px]">
        <div className="h-2 w-11 rounded-[3px] border-2 border-dashed border-os-container" />
      </div>
    </Tile>
  );
}

function TermColumnsArt() {
  return (
    <Tile art="term-columns" wide className="items-stretch justify-start gap-1 px-2 py-[7px]">
      <div className="flex flex-1 flex-col gap-[3px] rounded bg-os-container p-1">
        <div className="h-[3px] w-2.5 rounded-[2px] bg-os-container-hi" />
      </div>
      <div className="flex flex-1 flex-col gap-[3px] rounded bg-os-accent p-1">
        <div className="h-[3px] w-2.5 rounded-[2px] bg-os-bg opacity-60" />
      </div>
      <div className="flex-1 rounded border-2 border-dashed border-os-container" />
      <div className="flex-1 rounded border-2 border-dashed border-os-container" />
    </Tile>
  );
}

function WeekSlotArt() {
  return (
    <Tile art="week-slot" wide className="items-stretch justify-start gap-[3px] px-[9px] py-[7px]">
      <div className="flex-1 rounded-[3px] bg-os-container opacity-50" />
      <div className="flex-1 rounded-[3px] bg-os-container opacity-50" />
      <div className="relative flex flex-1 items-center rounded-[3px] px-0.5">
        <div className="absolute inset-0 rounded-[3px] bg-os-container opacity-50" />
        <div className="relative h-4 w-full rounded-[3px] border-[1.5px] border-dashed border-os-bg bg-os-accent" />
      </div>
      <div className="flex-1 rounded-[3px] bg-os-container opacity-50" />
      <div className="flex-1 rounded-[3px] bg-os-container opacity-50" />
    </Tile>
  );
}

function DoorArt() {
  return (
    <Tile art="door" className="items-end overflow-clip">
      <svg viewBox="0 0 60 46" width="60" height="46" fill="none" className="shrink-0">
        <path d="M18 4h24v42H18z" className="fill-os-accent" />
        <path d="M18 4l14 4v38l-14-0z" className="fill-os-container-hi" />
        <circle cx="28" cy="27" r="1.8" className="fill-os-bg" />
        <path d="M14 4h32M14 4v42M46 4v42" className="stroke-os-container-hi" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    </Tile>
  );
}

function DayCheckArt() {
  return (
    <Tile art="day-check">
      <div className="flex h-[38px] w-[46px] flex-col overflow-clip rounded-[5px] bg-os-container-hi">
        <div className="h-[9px] shrink-0 bg-os-container" />
        <div className="flex flex-wrap gap-[3px] px-[5px] py-1">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={`h-2 w-[9px] rounded-[2px] ${i === 2 ? "bg-os-accent" : "bg-os-bg opacity-55"}`} />
          ))}
        </div>
      </div>
    </Tile>
  );
}

function TermCalendarArt() {
  return (
    <Tile art="term-calendar">
      <svg viewBox="0 0 40 38" width="40" height="38" fill="none">
        <rect x="2" y="5" width="36" height="31" rx="4" className="fill-os-container-hi" />
        <rect x="2" y="5" width="36" height="9" rx="4" className="fill-os-container" />
        <path d="M11 2v7M29 2v7" className="stroke-os-container-hi" strokeWidth="3" strokeLinecap="round" />
        {[
          [8, 18],
          [17, 18],
          [26, 18],
          [8, 26],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="7" height="6" rx="1.5" className="fill-os-bg" opacity="0.7" />
        ))}
        <rect x="17" y="26" width="7" height="6" rx="1.5" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

export const calendarArt = {
  "timeline-bars": TimelineBarsArt,
  "term-columns": TermColumnsArt,
  "week-slot": WeekSlotArt,
  door: DoorArt,
  "day-check": DayCheckArt,
  "term-calendar": TermCalendarArt,
};
