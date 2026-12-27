import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronsUpDown, GraduationCap, HardDrive, Home, LayoutTemplate, Lock, Trash2, Users, Shield } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";
import { areaTint } from "~/lib/nav-areas";
import type { SpaceLink, SpacesColumnData } from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";

export type ActiveSpace =
  | { kind: "home" }
  | { kind: "past" }
  | { kind: "templates" }
  | { kind: "trash" }
  | { kind: "other" }
  | { kind: "mine" | "lab" | "core" }
  | { kind: "all-projects" }
  | { kind: "all-courses" }
  | { kind: "project" | "course"; id: string };

const ROW =
  "relative flex h-8 touch:h-[44px] w-full items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors";
const IDLE = "text-muted-foreground hover:bg-os-hover hover:text-foreground";
const ACTIVE = "font-semibold text-foreground";

function Row({ testid, active, onClick, children }: { testid: string; active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-testid={testid} aria-current={active ? "page" : undefined} onClick={onClick} className={cn(ROW, active ? ACTIVE : IDLE)}>
      {children}
    </button>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="px-2 pb-1 pt-4 text-xs font-semibold text-os-muted">{children}</p>;
}

function Count({ n }: { n: number | string }) {
  return <span className="ml-auto text-xs tabular-nums text-os-muted">{n}</span>;
}

export function isActive(active: ActiveSpace, kind: ActiveSpace["kind"], id?: string): boolean {
  return active.kind === kind && (id === undefined || ("id" in active && active.id === id));
}

type SpacesListProps = {
  data: SpacesColumnData;
  active: ActiveSpace;
  /** How many items are in Trash, once known. */
  trashCount?: string;
  onHome: () => void;
  onSpace: (target: { kind: "mine" | "lab" | "core" | "all-projects" | "all-courses" } | { kind: "project" | "course"; id: string }) => void;
  onTemplates: () => void;
  onPast: () => void;
  onTrash: () => void;
};

/** The places in Drive: Home, My Drive, Lab, Core, your projects and courses, then Templates, Past and Trash. */
export function SpacesList({
  data,
  active,
  trashCount,
  onHome,
  onSpace,
  onTemplates,
  onPast,
  onTrash,
  className,
  style,
}: SpacesListProps & { className?: string; style?: CSSProperties }) {
  const navRef = useRef<HTMLElement | null>(null);
  const [pill, setPill] = useState<{ top: number; height: number; left: number; width: number } | null>(null);
  const activeKey = "id" in active ? `${active.kind}:${active.id}` : active.kind;
  useLayoutEffect(() => {
    const nav = navRef.current;
    const place = () => {
      const row = nav?.querySelector<HTMLElement>('[aria-current="page"]');
      setPill(row ? { top: row.offsetTop, height: row.offsetHeight, left: row.offsetLeft, width: row.offsetWidth } : null);
    };
    place();
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [activeKey, data]);
  const spaceRows = (kind: "project" | "course", spaces: SpaceLink[]) =>
    spaces.map((s) => (
      <Row key={s.id} testid={`drive-space-${kind}-${s.id}`} active={isActive(active, kind, s.id)} onClick={() => onSpace({ kind, id: s.id })}>
        <SpaceTile id={s.id} name={s.name} iconEmoji={s.iconEmoji} />
        <span className="truncate">{s.name}</span>
      </Row>
    ));
  return (
    <nav
      aria-label="Spaces"
      ref={navRef}
      className={cn("relative flex flex-col gap-0.5", className)}
      style={style}
    >
      {pill && (
        <span
          aria-hidden
          data-testid="drive-space-pill"
          style={pill}
          className="absolute inset-x-0 rounded-lg bg-[color-mix(in_srgb,var(--area-tint)_var(--os-rail-pill-mix,16%),transparent)] transition-[top,height] duration-slide motion-reduce:transition-none"
        />
      )}
      <Row testid="drive-space-home" active={isActive(active, "home")} onClick={onHome}>
        <Home className="size-icon shrink-0" />
        Home
      </Row>
      <Row testid="drive-space-mine" active={isActive(active, "mine")} onClick={() => onSpace({ kind: "mine" })}>
        <HardDrive className="size-icon shrink-0" />
        My Drive
      </Row>
      <Row testid="drive-space-lab" active={isActive(active, "lab")} onClick={() => onSpace({ kind: "lab" })}>
        <Users className="size-icon shrink-0" />
        Lab
      </Row>
      {data.showCore && (
        <Row testid="drive-space-core" active={isActive(active, "core")} onClick={() => onSpace({ kind: "core" })}>
          <Shield className="size-icon shrink-0" />
          Core
          <Lock data-testid="drive-space-core-tag" aria-label="Core only" className="ml-auto size-icon-sm shrink-0 text-os-muted" />
        </Row>
      )}

      <Label>Projects</Label>
      {spaceRows("project", data.projects)}
      <Row testid="drive-space-all-projects" active={isActive(active, "all-projects")} onClick={() => onSpace({ kind: "all-projects" })}>
        <Users className="size-icon shrink-0" />
        All projects
        <Count n={data.allProjectsCount} />
      </Row>

      {(data.courses.length > 0 || data.allCoursesCount > 0) && (
        <>
          <Label>Courses</Label>
          {spaceRows("course", data.courses)}
          {data.allCoursesCount > 0 && (
            <Row testid="drive-space-all-courses" active={isActive(active, "all-courses")} onClick={() => onSpace({ kind: "all-courses" })}>
              <GraduationCap className="size-icon shrink-0" />
              All courses
              <Count n={data.allCoursesCount} />
            </Row>
          )}
        </>
      )}

      <div className="mt-3 flex flex-col gap-0.5 border-t border-border pt-3">
        <Row testid="drive-space-templates" active={isActive(active, "templates")} onClick={onTemplates}>
          <LayoutTemplate className="size-icon shrink-0" />
          Templates
        </Row>
        <Row testid="drive-space-past" active={isActive(active, "past")} onClick={onPast}>
          <Lock className="size-icon shrink-0" />
          Past
          <Count n={data.pastCount} />
        </Row>
        <Row testid="drive-space-trash" active={isActive(active, "trash")} onClick={onTrash}>
          <Trash2 className="size-icon shrink-0" />
          Trash
          {trashCount && <Count n={trashCount} />}
        </Row>
      </div>
    </nav>
  );
}

/** The places beside the page on a wide screen. */
export function SpacesColumn(props: SpacesListProps) {
  return (
    <div data-testid="drive-spaces-column" className="hidden w-[232px] shrink-0 self-stretch overflow-y-auto border-r border-border pr-3 lg:block">
      <SpacesList {...props} />
    </div>
  );
}

/** The same places on a small screen: a button that names where you are and opens the list. */
export function PlacesButton({ title, line, icon, ...props }: SpacesListProps & { title: string; line?: string; icon: ReactNode }) {
  const [open, setOpen] = useState(false);
  const then =
    <A extends unknown[]>(go: (...args: A) => void) =>
    (...args: A) => {
      setOpen(false);
      go(...args);
    };
  return (
    <div className="lg:hidden">
      <Button
        variant="secondary"
        data-testid="drive-places-button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="h-auto min-h-[44px] w-full justify-start gap-3 border border-os-container-hi bg-card py-1.5 text-left"
      >
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{title}</span>
          {line && <span className="block truncate text-xs text-muted-foreground">{line}</span>}
        </span>
        <ChevronsUpDown className="size-icon shrink-0 text-muted-foreground" aria-hidden />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="drive-places-title"
        className={cn("fixed inset-0 flex items-end bg-os-overlay", Z.modal)}
        containerClassName="os-modal-card os-modal-card--sheet max-h-[85dvh] w-full overflow-y-auto outline-none"
      >
        <ModalHeader titleId="drive-places-title" title="Places" onClose={() => setOpen(false)} className="items-center!" />
        <SpacesList
          {...props}
          style={{ "--area-tint": areaTint("drive") } as CSSProperties}
          onHome={then(props.onHome)}
          onSpace={then(props.onSpace)}
          onTemplates={then(props.onTemplates)}
          onPast={then(props.onPast)}
          onTrash={then(props.onTrash)}
        />
      </Modal>
    </div>
  );
}
