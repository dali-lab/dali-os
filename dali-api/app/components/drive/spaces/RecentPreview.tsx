import { useState, type ReactNode } from "react";
import { cn } from "~/lib/cn";
import { categorize, getExtension, resolveContentType } from "~/lib/file-type";
import type { HomeItem } from "~/drive/lib/space-ui";
import { useFetchedJson } from "./use-fetched-json";

export type RecentVisual =
  | "doc"
  | "notebook"
  | "form"
  | "whiteboard"
  | "slides"
  | "image"
  | "pdf"
  | "spreadsheet"
  | "word"
  | "presentation"
  | "video"
  | "audio"
  | "text"
  | "archive"
  | "model3d"
  | "other";

const SPREADSHEET = /spreadsheet|ms-excel|text\/csv|tab-separated/;
const WORD = /wordprocessing|msword/;
const PRESENTATION = /presentation|ms-powerpoint/;

export function recentVisual(item: Pick<HomeItem, "kind" | "title" | "contentType" | "notebook">): RecentVisual {
  if (item.kind === "form") return "form";
  if (item.kind === "whiteboard") return "whiteboard";
  if (item.kind === "slides") return "slides";
  if (item.kind !== "file") return item.notebook ? "notebook" : "doc";
  const ct = resolveContentType(item.title, item.contentType).toLowerCase();
  if (SPREADSHEET.test(ct)) return "spreadsheet";
  if (WORD.test(ct)) return "word";
  if (PRESENTATION.test(ct)) return "presentation";
  const category = categorize({ fileName: item.title, contentType: item.contentType });
  if (category === "office") return "other";
  return category;
}

export function extensionLabel(title: string): string {
  const ext = getExtension(title).slice(1).toUpperCase();
  return ext && ext.length <= 4 ? ext : "FILE";
}

const SHEET = "flex h-[100px] w-32 shrink-0 flex-col rounded-t-md bg-os-raised px-3 py-3.5";
const LINE = "h-1 rounded-sm bg-os-container";
const BADGE = "rounded-[3px] px-1 text-[9px] font-extrabold leading-3 tracking-[0.06em]";
const LIFTED = "shadow-[0_1px_2px_var(--color-os-shadow)]";

function Backdrop({ fill, children, center = false }: { fill: string; children: ReactNode; center?: boolean }) {
  return (
    <div
      data-testid="drawn-preview"
      aria-hidden
      className={cn("flex h-full w-full justify-center", center ? "items-center" : "pt-4", fill)}
    >
      {children}
    </div>
  );
}

function TitleRow({ badge, badgeClass }: { badge?: string; badgeClass?: string }) {
  if (!badge) return <span className="h-[7px] w-[70px] rounded-[3px] bg-os-fg" />;
  return (
    <div className="flex items-center justify-between">
      <span className="h-[7px] w-[58px] rounded-[3px] bg-os-fg" />
      <span className={cn(BADGE, badgeClass)}>{badge}</span>
    </div>
  );
}

function DocSheet({ badge, badgeClass }: { badge?: string; badgeClass?: string }) {
  return (
    <div className={cn(SHEET, "gap-[7px]")}>
      <TitleRow badge={badge} badgeClass={badgeClass} />
      <span className={LINE} />
      <span className={LINE} />
      <span className={cn(LINE, "w-20")} />
      <span className={LINE} />
    </div>
  );
}

function NotebookSheet() {
  return (
    <div className={cn(SHEET, "gap-[7px] pt-2.5")}>
      <div className="flex gap-1">
        <span className="h-2 w-[26px] rounded-[3px] bg-os-accent" />
        <span className="h-2 w-[26px] rounded-[3px] bg-os-container" />
        <span className="h-2 w-[26px] rounded-[3px] bg-os-container" />
      </div>
      <span className="h-[7px] w-[62px] rounded-[3px] bg-os-fg" />
      <span className={LINE} />
      <span className={LINE} />
      <span className={cn(LINE, "w-[70px]")} />
    </div>
  );
}

function FormSheet() {
  return (
    <div className={cn(SHEET, "gap-2")}>
      <span className="h-1.5 w-[60px] rounded-[3px] bg-[var(--os-role-violet-ink)]" />
      <span className="h-3.5 rounded-[4px] border border-os-container" />
      <span className="h-1.5 w-[50px] rounded-[3px] bg-os-container" />
      <span className="h-3.5 rounded-[4px] border border-os-container" />
    </div>
  );
}

function TextSheet() {
  return (
    <div className={cn(SHEET, "gap-[7px]")}>
      <span className="h-1 w-11 rounded-sm bg-os-accent" />
      <span className="ml-2.5 h-1 w-[70px] rounded-sm bg-os-container-hi" />
      <span className={cn(LINE, "ml-2.5 w-[54px]")} />
      <span className={cn(LINE, "ml-5 w-[60px]")} />
      <span className="h-1 w-4 rounded-sm bg-os-accent" />
    </div>
  );
}

function GridSheet() {
  return (
    <div className="flex h-[100px] w-32 shrink-0 flex-col rounded-t-md bg-os-raised px-2.5 pt-3">
      <span className="h-3 rounded-t-sm bg-[var(--os-role-green-fill)]" />
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className={cn("flex h-3", row < 4 && "border-b border-os-container")}>
          <span className="w-[30px] border-r border-os-container" />
        </div>
      ))}
    </div>
  );
}

function SlideFrame({ ink, fill, badge }: { ink: string; fill: string; badge?: string }) {
  return (
    <div className={cn("flex h-[77px] w-[136px] flex-col gap-1.5 rounded-[4px] bg-os-raised p-3.5", LIFTED)}>
      {badge ? (
        <div className="flex items-center justify-between">
          <span className={cn("h-2 w-16 rounded-[3px]", ink)} />
          <span className={cn(BADGE, "bg-[var(--os-role-orange-fill)] text-[var(--os-role-orange-ink)]")}>{badge}</span>
        </div>
      ) : (
        <span className={cn("h-2 w-[72px] rounded-[3px]", ink)} />
      )}
      <span className="h-1 w-24 rounded-sm bg-os-container" />
      <div className="flex gap-1.5 pt-1">
        <span className={cn("h-[22px] flex-1 rounded-[3px]", fill)} />
        <span className={cn("h-[22px] flex-1 rounded-[3px]", fill)} />
      </div>
    </div>
  );
}

function Whiteboard() {
  return (
    <div data-testid="drawn-preview" aria-hidden className="relative h-full w-full bg-[var(--os-role-cyan-fill)]">
      <span className="absolute left-[34px] top-[22px] h-10 w-11 rounded-[4px] border border-[color:color-mix(in_srgb,var(--os-role-amber-ink)_25%,transparent)] bg-[var(--os-role-amber-fill)]" />
      <span className="absolute left-[112px] top-[30px] h-8 w-[54px] rounded-2xl border-2 border-[color:var(--os-role-cyan-ink)] opacity-60" />
      <span className="absolute left-20 top-11 h-0.5 w-[30px] bg-[var(--os-role-cyan-ink)] opacity-60" />
      <span className="absolute left-[66px] top-[74px] h-7 w-12 rounded-[4px] border border-[color:color-mix(in_srgb,var(--os-role-pink-ink)_25%,transparent)] bg-[var(--os-role-pink-fill)]" />
    </div>
  );
}

const WAVE = [
  ["h-3.5", "opacity-45"],
  ["h-7", "opacity-60"],
  ["h-11", ""],
  ["h-[30px]", "opacity-75"],
  ["h-[52px]", ""],
  ["h-[22px]", "opacity-60"],
  ["h-[38px]", "opacity-80"],
  ["h-[18px]", "opacity-50"],
  ["h-8", "opacity-70"],
  ["h-3", "opacity-45"],
];

const IMAGE_BARS = [
  ["h-12", "opacity-35"],
  ["h-[76px]", "opacity-60"],
  ["h-[60px]", "opacity-45"],
  ["h-[88px]", ""],
];

function ImagePlaceholder() {
  return (
    <div data-testid="image-placeholder" aria-hidden className="flex h-full w-full items-end justify-center gap-2.5 bg-[var(--os-role-teal-fill)] px-5 pb-[18px]">
      {IMAGE_BARS.map(([h, o], i) => (
        <span key={i} className={cn("w-[30px] shrink-0 rounded-[4px] bg-[var(--os-role-teal-ink)]", h, o)} />
      ))}
    </div>
  );
}

function ImageThumb({ fileId }: { fileId: string }) {
  const fetched = useFetchedJson<{ url: string }>(`/api/drive/preview?fileId=${encodeURIComponent(fileId)}`);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative h-full w-full">
      {!loaded && <ImagePlaceholder />}
      {fetched.status === "ready" && (
        <img
          src={fetched.data.url}
          alt=""
          onLoad={() => setLoaded(true)}
          className={cn("absolute inset-0 h-full w-full object-cover", loaded ? "" : "invisible")}
        />
      )}
    </div>
  );
}

export function RecentPreview({ item }: { item: HomeItem }) {
  const visual = recentVisual(item);
  switch (visual) {
    case "image":
      return <ImageThumb fileId={item.id} />;
    case "notebook":
      return <Backdrop fill="bg-os-card"><NotebookSheet /></Backdrop>;
    case "form":
      return <Backdrop fill="bg-[var(--os-role-violet-fill)]"><FormSheet /></Backdrop>;
    case "whiteboard":
      return <Whiteboard />;
    case "slides":
      return (
        <Backdrop center fill="bg-[var(--os-role-amber-fill)]">
          <SlideFrame ink="bg-[var(--os-role-amber-ink)]" fill="bg-[var(--os-role-amber-fill)]" />
        </Backdrop>
      );
    case "presentation":
      return (
        <Backdrop center fill="bg-[var(--os-role-orange-fill)]">
          <SlideFrame ink="bg-[var(--os-role-orange-ink)]" fill="bg-[var(--os-role-orange-fill)]" badge={extensionLabel(item.title)} />
        </Backdrop>
      );
    case "pdf":
      return (
        <Backdrop fill="bg-[var(--os-role-red-fill)]">
          <DocSheet badge="PDF" badgeClass="bg-[var(--os-role-red-fill)] text-[var(--os-role-red-ink)]" />
        </Backdrop>
      );
    case "word":
      return (
        <Backdrop fill="bg-[var(--os-role-blue-fill)]">
          <DocSheet badge={extensionLabel(item.title)} badgeClass="bg-[var(--os-role-blue-fill)] text-[var(--os-role-blue-ink)]" />
        </Backdrop>
      );
    case "spreadsheet":
      return <Backdrop fill="bg-[var(--os-role-green-fill)]"><GridSheet /></Backdrop>;
    case "text":
      return <Backdrop fill="bg-os-card"><TextSheet /></Backdrop>;
    case "video":
      return (
        <Backdrop center fill="bg-[var(--os-role-indigo-fill)]">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--os-role-indigo-ink)]">
            <svg width="14" height="16" viewBox="0 0 14 16">
              <path d="M2 1.5 L12.5 8 L2 14.5 Z" fill="var(--os-role-indigo-fill)" />
            </svg>
          </span>
        </Backdrop>
      );
    case "audio":
      return (
        <Backdrop center fill="gap-1 bg-[var(--os-role-pink-fill)]">
          {WAVE.map(([h, o], i) => (
            <span key={i} className={cn("w-1 rounded-sm bg-[var(--os-role-pink-ink)]", h, o)} />
          ))}
        </Backdrop>
      );
    case "archive":
      return (
        <Backdrop center fill="bg-[var(--os-role-sand-fill)]">
          <span className={cn("flex h-[72px] w-16 justify-center rounded-md bg-os-raised", LIFTED)}>
            <span className="flex w-2 flex-col gap-[3px] pt-1.5">
              <span className="h-[5px] rounded-[1px] bg-[var(--os-role-sand-ink)]" />
              <span className="h-[5px] rounded-[1px] bg-[var(--os-role-sand-ink)] opacity-50" />
              <span className="h-[5px] rounded-[1px] bg-[var(--os-role-sand-ink)]" />
              <span className="h-[5px] rounded-[1px] bg-[var(--os-role-sand-ink)] opacity-50" />
              <span className="h-3 rounded-sm bg-[var(--os-role-sand-ink)]" />
            </span>
          </span>
        </Backdrop>
      );
    case "model3d":
      return (
        <Backdrop center fill="bg-[var(--os-role-lime-fill)]">
          <svg width="72" height="76" viewBox="0 0 72 76" fill="none">
            <path d="M36 4 L66 20 L66 56 L36 72 L6 56 L6 20 Z" fill="var(--color-os-bg)" stroke="var(--os-role-lime-ink)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M6 20 L36 36 L66 20 M36 36 L36 72" stroke="var(--os-role-lime-ink)" strokeWidth="2" strokeLinejoin="round" opacity="0.6" />
          </svg>
        </Backdrop>
      );
    case "other":
      return (
        <Backdrop center fill="bg-[var(--os-role-slate-fill)]">
          <span className={cn("flex h-[74px] w-[60px] items-end justify-center rounded-md bg-os-raised pb-3", LIFTED)}>
            <span className="text-[11px] font-extrabold leading-[14px] tracking-[0.06em] text-[var(--os-role-slate-ink)]">{extensionLabel(item.title)}</span>
          </span>
        </Backdrop>
      );
    default:
      return <Backdrop fill="bg-os-card"><DocSheet /></Backdrop>;
  }
}
