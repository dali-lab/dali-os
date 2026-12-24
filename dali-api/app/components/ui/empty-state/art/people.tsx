import { CheckGlyph, IconBadge, Tile } from "../parts";

function PairsArt() {
  return (
    <div
      data-empty-state-art="pairs"
      className="flex h-14 w-28 items-center gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi px-2.5"
      aria-hidden
    >
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
      <div className="flex-1 border-t-2 border-dashed border-os-accent-ink" />
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
    </div>
  );
}

const PLUS = (
  <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
    <path d="M6 2.5v7M2.5 6h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

function HuddleArt() {
  return (
    <Tile art="huddle">
      <svg width="56" height="34" viewBox="0 0 56 34">
        <circle cx="13" cy="13" r="5" className="fill-os-container" />
        <path d="M4 32a9 9 0 0 1 18 0z" className="fill-os-container" />
        <circle cx="43" cy="13" r="5" className="fill-os-container" />
        <path d="M34 32a9 9 0 0 1 18 0z" className="fill-os-container" />
        <circle cx="28" cy="10" r="6.5" className="fill-os-container-hi" />
        <path d="M16 34a12 12 0 0 1 24 0z" className="fill-os-container-hi" />
      </svg>
      <IconBadge icon={PLUS} />
    </Tile>
  );
}

function GradCapArt() {
  return (
    <Tile art="grad-cap">
      <svg width="48" height="34" viewBox="0 0 48 34">
        <path d="M24 3L2 12l22 9 22-9-22-9z" className="fill-os-container-hi" />
        <path d="M12 17v8c0 3 5.4 6 12 6s12-3 12-6v-8l-12 5-12-5z" className="fill-os-container" />
        <path d="M42 13.5v10" fill="none" className="stroke-os-accent" strokeWidth="2" strokeLinecap="round" />
        <circle cx="42" cy="26" r="2.6" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

function BuildingsArt() {
  return (
    <Tile art="buildings" className="items-end!">
      <svg width="60" height="42" viewBox="0 0 60 42">
        <rect x="6" y="10" width="22" height="32" rx="2" className="fill-os-container-hi" />
        <rect x="30" y="20" width="18" height="22" rx="2" className="fill-os-container" />
        <path
          d="M11 16h4M19 16h4M11 23h4M19 23h4M11 30h4M19 30h4M35 26h3M41 26h3M35 32h3M41 32h3"
          fill="none"
          className="stroke-os-bg opacity-75"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect x="14" y="35" width="6" height="7" rx="1" className="fill-os-accent" />
      </svg>
      <IconBadge icon={PLUS} />
    </Tile>
  );
}

function ReferralArt() {
  return (
    <Tile art="referral" wide>
      <svg width="80" height="36" viewBox="0 0 80 36">
        <circle cx="14" cy="12" r="6" className="fill-os-container-hi" />
        <path d="M3 32a11 11 0 0 1 22 0z" className="fill-os-container-hi" />
        <path d="M30 20c8-10 16-10 24 0" fill="none" className="stroke-os-accent" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 3" />
        <path d="M50 15l4 5-6 1" fill="none" className="stroke-os-accent" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="58" y="8" width="18" height="24" rx="2" className="fill-os-container-hi" />
        <path d="M62 14h3M69 14h3M62 20h3M69 20h3" fill="none" className="stroke-os-bg opacity-75" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </Tile>
  );
}

function PersonCheckArt() {
  return (
    <Tile art="person-check">
      <svg width="32" height="34" viewBox="0 0 32 34">
        <circle cx="16" cy="10" r="8" className="fill-os-container-hi" />
        <path d="M2 33a14 14 0 0 1 28 0z" className="fill-os-container-hi" />
      </svg>
      <IconBadge icon={<CheckGlyph />} />
    </Tile>
  );
}

function PeopleRowArt() {
  return (
    <Tile art="people-row" className="items-end! gap-1 pb-1.5">
      <svg width="22" height="30" viewBox="0 0 22 30">
        <circle cx="11" cy="8" r="6" className="fill-os-container-hi" />
        <path d="M1 28a10 10 0 0 1 20 0z" className="fill-os-container-hi" />
      </svg>
      <svg width="26" height="36" viewBox="0 0 22 30">
        <circle cx="11" cy="8" r="6" className="fill-os-accent stroke-os-accent" strokeWidth="1.4" />
        <path d="M1 28a10 10 0 0 1 20 0z" className="fill-os-accent stroke-os-accent" strokeWidth="1.4" />
      </svg>
      <svg width="22" height="30" viewBox="0 0 22 30">
        <circle cx="11" cy="8" r="6" className="fill-os-container-hi" />
        <path d="M1 28a10 10 0 0 1 20 0z" className="fill-os-container-hi" />
      </svg>
    </Tile>
  );
}

export const peopleArt = {
  pairs: PairsArt,
  huddle: HuddleArt,
  "grad-cap": GradCapArt,
  buildings: BuildingsArt,
  referral: ReferralArt,
  "person-check": PersonCheckArt,
  "people-row": PeopleRowArt,
};
