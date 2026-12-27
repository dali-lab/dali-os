import { IconBadge, Tile } from "../parts";

const PLUS = (
  <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
    <path d="M6 2.5v7M2.5 6h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const UPLOAD = (
  <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
    <path d="M6 9.5V2.5M3 5l3-3 3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function ReceiptArt() {
  return (
    <Tile art="receipt">
      <svg width="30" height="40" viewBox="0 0 30 40">
        <path d="M2 2h26v34l-4.3-3-4.4 3-4.3-3-4.4 3-4.3-3L2 36V2z" className="fill-os-container-hi" />
        <path d="M7 9h12M7 14h16M7 19h9" fill="none" className="stroke-background opacity-70" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="6" y="24" width="18" height="5" rx="2" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

function CardPlusArt() {
  return (
    <Tile art="card-plus">
      <svg width="50" height="32" viewBox="0 0 50 32">
        <rect x="1" y="1" width="48" height="30" rx="5" className="fill-os-container-hi" />
        <rect x="1" y="7" width="48" height="5" className="fill-background opacity-55" />
        <rect x="7" y="17" width="9" height="7" rx="1.5" className="fill-muted" />
        <path d="M22 22h14" fill="none" className="stroke-background opacity-70" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <IconBadge icon={PLUS} />
    </Tile>
  );
}

const STATEMENT_LINES = [
  ["w-3.5", "w-1.5"],
  ["w-[18px]", "w-1.5"],
  ["w-3", "w-1.5"],
  ["w-4", "w-1.5"],
];

function StatementUploadArt() {
  return (
    <Tile art="statement-upload">
      <div className="flex h-10 w-10 flex-col gap-1 rounded-[4px] bg-os-container-hi p-1.5">
        {STATEMENT_LINES.map(([left, right]) => (
          <div key={left} className="flex justify-between">
            <div className={`h-[3px] ${left} rounded-[2px] bg-background opacity-70`} />
            <div className={`h-[3px] ${right} rounded-[2px] bg-background opacity-70`} />
          </div>
        ))}
      </div>
      <IconBadge icon={UPLOAD} />
    </Tile>
  );
}

function TimesheetArt() {
  return (
    <Tile art="timesheet">
      <svg width="60" height="34" viewBox="0 0 60 34">
        <rect x="1" y="1" width="58" height="32" rx="4" className="fill-background stroke-os-container-hi" strokeWidth="2" />
        <rect x="1" y="1" width="58" height="8" rx="3" className="fill-os-container-hi" />
        <path d="M15 9v24M30 9v24M45 9v24M1 17h58M1 25h58" fill="none" className="stroke-border" strokeWidth="1.5" />
      </svg>
      <IconBadge
        icon={
          <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.6" />
            <path d="M6 3.5V6l1.6 1.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        }
      />
    </Tile>
  );
}

export const moneyArt = {
  receipt: ReceiptArt,
  "card-plus": CardPlusArt,
  "statement-upload": StatementUploadArt,
  timesheet: TimesheetArt,
};
