import { PlusBadge, Row } from "../parts";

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

export const workArt = {
  default: DefaultArt,
  columns: ColumnsArt,
  job: () => <OpportunityArt art="job" />,
  coffee: () => <OpportunityArt art="coffee" />,
  "job-coffee": () => <OpportunityArt art="job-coffee" />,
};
