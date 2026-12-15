import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GraduationCap, HardDrive, Home, Lock, Trash2, Users, Shield } from "lucide-react";
import { cn } from "~/lib/cn";
import type { SpaceLink, SpacesColumnData } from "~/drive/lib/space-ui";
import { SpaceTile } from "./SpaceTile";

export type ActiveSpace =
  | { kind: "home" }
  | { kind: "past" }
  | { kind: "other" }
  | { kind: "mine" | "lab" | "core" }
  | { kind: "all-projects" }
  | { kind: "all-courses" }
  | { kind: "project" | "course"; id: string };

const ROW =
  "relative flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors";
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
  return <p className="px-2 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-os-muted">{children}</p>;
}

function Count({ n }: { n: number }) {
  return <span className="ml-auto text-xs tabular-nums text-os-muted">{n}</span>;
}

export function isActive(active: ActiveSpace, kind: ActiveSpace["kind"], id?: string): boolean {
  return active.kind === kind && (id === undefined || ("id" in active && active.id === id));
}

/** The spaces list inside the Drive page: Home, My Drive, Lab, Core, your projects and courses, then Past and Trash. */
export function SpacesColumn({
  data,
  active,
  onHome,
  onSpace,
  onPast,
  onTrash,
}: {
  data: SpacesColumnData;
  active: ActiveSpace;
  onHome: () => void;
  onSpace: (target: { kind: "mine" | "lab" | "core" | "all-projects" | "all-courses" } | { kind: "project" | "course"; id: string }) => void;
  onPast: () => void;
  onTrash: () => void;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);
  const activeKey = "id" in active ? `${active.kind}:${active.id}` : active.kind;
  useLayoutEffect(() => {
    const row = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    setPill(row ? { top: row.offsetTop, height: row.offsetHeight } : null);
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
      data-testid="drive-spaces-column"
      className="relative flex w-[232px] shrink-0 flex-col gap-0.5 self-stretch overflow-y-auto border-r border-border pr-3"
    >
      {pill && (
        <span
          aria-hidden
          data-testid="drive-space-pill"
          style={pill}
          className="absolute left-0 right-3 rounded-lg bg-[color-mix(in_srgb,var(--area-tint)_var(--os-rail-pill-mix,16%),transparent)] transition-[top,height] duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
        />
      )}
      <Row testid="drive-space-home" active={isActive(active, "home")} onClick={onHome}>
        <Home className="h-4 w-4 shrink-0" />
        Home
      </Row>
      <Row testid="drive-space-mine" active={isActive(active, "mine")} onClick={() => onSpace({ kind: "mine" })}>
        <HardDrive className="h-4 w-4 shrink-0" />
        My Drive
      </Row>
      <Row testid="drive-space-lab" active={isActive(active, "lab")} onClick={() => onSpace({ kind: "lab" })}>
        <Users className="h-4 w-4 shrink-0" />
        Lab
      </Row>
      {data.showCore && (
        <Row testid="drive-space-core" active={isActive(active, "core")} onClick={() => onSpace({ kind: "core" })}>
          <Shield className="h-4 w-4 shrink-0" />
          Core
          <Lock data-testid="drive-space-core-tag" aria-label="Core only" className="ml-auto h-3.5 w-3.5 shrink-0 text-os-muted" />
        </Row>
      )}

      <Label>Projects</Label>
      {spaceRows("project", data.projects)}
      <Row testid="drive-space-all-projects" active={isActive(active, "all-projects")} onClick={() => onSpace({ kind: "all-projects" })}>
        <Users className="h-4 w-4 shrink-0" />
        All projects
        <Count n={data.allProjectsCount} />
      </Row>

      {(data.courses.length > 0 || data.allCoursesCount > 0) && (
        <>
          <Label>Courses</Label>
          {spaceRows("course", data.courses)}
          {data.allCoursesCount > 0 && (
            <Row testid="drive-space-all-courses" active={isActive(active, "all-courses")} onClick={() => onSpace({ kind: "all-courses" })}>
              <GraduationCap className="h-4 w-4 shrink-0" />
              All courses
              <Count n={data.allCoursesCount} />
            </Row>
          )}
        </>
      )}

      <div className="mt-3 flex flex-col gap-0.5 border-t border-border pt-3">
        <Row testid="drive-space-past" active={isActive(active, "past")} onClick={onPast}>
          <Lock className="h-4 w-4 shrink-0" />
          Past
          <Count n={data.pastCount} />
        </Row>
        <Row testid="drive-space-trash" active={false} onClick={onTrash}>
          <Trash2 className="h-4 w-4 shrink-0" />
          Trash
        </Row>
      </div>
    </nav>
  );
}


