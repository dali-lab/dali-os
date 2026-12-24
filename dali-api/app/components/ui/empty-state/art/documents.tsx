import { Clock, Star } from "lucide-react";
import { CheckGlyph, IconBadge, Row, Sheet, Tile } from "../parts";

function StarredArt() {
  return (
    <div
      data-empty-state-art="starred"
      className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2"
      aria-hidden
    >
      <Row className="opacity-60" />
      <Row className="opacity-40" width="w-8" />
      <IconBadge icon={<Star className="h-3 w-3 fill-current" />} />
    </div>
  );
}

function RecentArt() {
  return (
    <div
      data-empty-state-art="recent"
      className="relative flex h-14 w-24 items-end justify-center gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi px-2"
      aria-hidden
    >
      <Sheet className="h-[34px] opacity-60" />
      <Sheet className="h-[42px] opacity-40" />
      <IconBadge icon={<Clock className="h-3 w-3" strokeWidth={2.5} />} />
    </div>
  );
}

function PlusGlyph() {
  return (
    <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
      <path d="M6 2.5v7M2.5 6h7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

function FolderUploadArt() {
  return (
    <Tile art="folder-upload">
      <svg viewBox="0 0 44 34" className="h-[34px] w-11">
        <path d="M2 6a3 3 0 0 1 3-3h10l4 4h17a3 3 0 0 1 3 3v3H2V6z" className="fill-os-container-hi" />
        <path d="M2 13h40l-3 17a3 3 0 0 1-3 2H6a3 3 0 0 1-3-2L2 13z" className="fill-os-container" />
      </svg>
      <IconBadge
        icon={
          <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
            <path d="M6 10V2.5M2.8 5.5L6 2.3l3.2 3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        }
      />
    </Tile>
  );
}

function TemplateCopyArt() {
  return (
    <Tile art="template-copy" className="gap-[5px]">
      <div className="flex h-8 w-6 shrink-0 flex-col gap-[3px] rounded-[3px] bg-os-container-hi px-1 py-1.5">
        <div className="h-[3px] w-3 rounded-[2px] bg-os-bg opacity-70" />
        <div className="h-[3px] rounded-[2px] bg-os-bg opacity-70" />
        <div className="h-[3px] rounded-[2px] bg-os-bg opacity-70" />
      </div>
      <svg viewBox="0 0 14 10" fill="none" className="h-2.5 w-3.5 shrink-0 text-os-accent-ink">
        <path d="M1 5h11M8.5 1.5L12 5l-3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="flex h-8 w-6 shrink-0 flex-col gap-[3px] rounded-[3px] border-2 border-dashed border-os-accent-ink px-0.5 py-1">
        <div className="h-[3px] w-3 rounded-[2px] bg-os-accent" />
        <div className="h-[3px] rounded-[2px] bg-os-accent" />
        <div className="h-[3px] rounded-[2px] bg-os-accent" />
      </div>
    </Tile>
  );
}

function NotebookArt() {
  return (
    <Tile art="notebook">
      <svg viewBox="0 0 56 40" fill="none" className="h-10 w-14">
        <rect x="6" y="3" width="28" height="35" rx="3" className="fill-os-container-hi" />
        <path d="M3 9h6M3 15h6M3 21h6M3 27h6M3 33h6" strokeWidth="2.5" strokeLinecap="round" className="stroke-os-container" />
        <path d="M14 12h14M14 18h10" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" className="stroke-os-bg" />
        <path d="M40 34l2-8 9-15 4 2.5-9 15-6 5.5z" strokeWidth="1.6" strokeLinejoin="round" className="fill-os-accent stroke-os-accent" />
      </svg>
    </Tile>
  );
}

function BlankSlideArt() {
  return (
    <Tile art="blank-slide">
      <div className="flex h-9 w-16 flex-col items-center justify-center gap-1 rounded-sm bg-os-container-hi">
        <div className="h-[5px] w-[30px] rounded-[2px] bg-os-bg opacity-80" />
        <div className="h-[3px] w-5 rounded-[2px] bg-os-bg opacity-60" />
      </div>
      <IconBadge icon={<PlusGlyph />} />
    </Tile>
  );
}

function SignedPageArt() {
  return (
    <Tile art="signed-page">
      <svg viewBox="0 0 32 40" fill="none" className="h-10 w-8">
        <rect x="1" y="1" width="30" height="38" rx="3" className="fill-os-container-hi" />
        <path d="M6 9h16M6 14h20M6 19h12" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" className="stroke-os-bg" />
        <path d="M6 31c2-4 4-5 5-3s-1 4 1 4 3-5 5-4 0 3 2 3 3-2 5-2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="stroke-os-bg" />
      </svg>
      <IconBadge icon={<CheckGlyph />} />
    </Tile>
  );
}

function PageSealArt() {
  return (
    <Tile art="page-seal">
      <svg viewBox="0 0 42 40" fill="none" className="h-[46px] w-12">
        <rect x="1" y="1" width="28" height="38" rx="3" className="fill-os-container-hi" />
        <path d="M6 9h16M6 14h18M6 19h12" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" className="stroke-os-bg" />
        <path d="M27 32l-3 7 4-2 3 3 1-8M33 32l1 8 3-3 4 2-3-7" className="fill-os-accent" />
        <circle cx="31" cy="27" r="8" strokeWidth="1.8" className="fill-os-accent stroke-os-accent" />
        <circle cx="31" cy="27" r="3.5" strokeWidth="1.4" className="stroke-os-bg" />
      </svg>
    </Tile>
  );
}

function PhotoArt() {
  return (
    <Tile art="photo">
      <svg viewBox="0 0 48 36" className="h-9 w-12">
        <rect x="1" y="1" width="46" height="34" rx="5" className="fill-os-container" />
        <circle cx="34" cy="11" r="5" className="fill-os-accent" />
        <path d="M1 26L14 14L24 24L31 18L47 30A5 5 0 0 1 42 35H6A5 5 0 0 1 1 30Z" className="fill-os-container-hi" />
      </svg>
    </Tile>
  );
}

function PhotoGridArt() {
  return (
    <Tile art="photo-grid" className="gap-1">
      <div className="h-5 w-5 rounded-sm bg-os-container-hi" />
      <div className="h-5 w-5 rounded-sm border-2 border-dashed border-os-container" />
      <div className="h-5 w-5 rounded-sm border-2 border-dashed border-os-container" />
      <IconBadge icon={<PlusGlyph />} />
    </Tile>
  );
}

function GradedSheetArt() {
  return (
    <Tile art="graded-sheet">
      <div className="flex h-[42px] w-10 shrink-0 flex-col gap-[5px] self-end rounded-t-sm bg-os-card px-1.5 py-[7px]">
        <div className="h-1 w-[18px] rounded-[2px] bg-os-container-hi" />
        <div className="h-[3px] w-[26px] rounded-[2px] bg-os-container" />
        <div className="h-[3px] w-[22px] rounded-[2px] bg-os-container" />
      </div>
      <svg viewBox="0 0 22 22" fill="none" className="absolute right-5 top-2 h-[22px] w-[22px] text-os-accent-ink">
        <circle cx="11" cy="11" r="9" stroke="currentColor" strokeWidth="2" />
        <path d="M7 11.3l2.6 2.6L15 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Tile>
  );
}

function CertificateArt() {
  return (
    <Tile art="certificate">
      <svg viewBox="0 0 58 40" fill="none" className="h-10 w-[58px]">
        <rect x="2" y="3" width="50" height="34" rx="3" strokeWidth="2.5" className="fill-os-card stroke-os-container-hi" />
        <rect x="14" y="10" width="26" height="4" rx="2" className="fill-os-container-hi" />
        <rect x="10" y="18" width="34" height="3" rx="1.5" className="fill-os-container" />
        <rect x="10" y="25" width="16" height="3" rx="1.5" className="fill-os-container" />
        <path d="M44 30l-3 9 5-3 4 3-2-9" className="fill-os-accent" />
        <circle cx="46" cy="28" r="7" className="fill-os-accent" />
      </svg>
    </Tile>
  );
}

function ApplicationStackArt() {
  return (
    <Tile art="application-stack">
      <div className="absolute left-9 top-2.5 h-[34px] w-9 origin-top-left rotate-[8deg] rounded-sm bg-os-container" />
      <div className="relative flex h-9 w-9 flex-col gap-1 rounded-sm border-2 border-os-container-hi bg-os-card p-[5px]">
        <div className="flex items-center gap-1">
          <div className="h-[9px] w-[9px] rounded-full bg-os-accent" />
          <div className="h-[3px] w-3 rounded-[2px] bg-os-container-hi" />
        </div>
        <div className="h-[3px] w-5 rounded-[2px] bg-os-container" />
        <div className="h-[3px] w-4 rounded-[2px] bg-os-container" />
      </div>
    </Tile>
  );
}

export const documentsArt = {
  starred: StarredArt,
  recent: RecentArt,
  "folder-upload": FolderUploadArt,
  "template-copy": TemplateCopyArt,
  notebook: NotebookArt,
  "blank-slide": BlankSlideArt,
  "signed-page": SignedPageArt,
  "page-seal": PageSealArt,
  photo: PhotoArt,
  "photo-grid": PhotoGridArt,
  "graded-sheet": GradedSheetArt,
  certificate: CertificateArt,
  "application-stack": ApplicationStackArt,
};
