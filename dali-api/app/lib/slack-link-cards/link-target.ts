import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";

export type LinkTarget =
  | { kind: "document" | "whiteboard" | "slides" | "file"; id: string }
  | { kind: "meeting"; id: string; occurrence: Date | null }
  | { kind: "project"; id: string }
  | { kind: "task"; id: string; projectId: string };

const PATHS = {
  document: /^\/documents\/([\w-]+)(?:\/public)?\/?$/,
  whiteboard: /^\/whiteboard\/([\w-]+)\/?$/,
  slides: /^\/slides\/([\w-]+)(?:\/present)?\/?$/,
  file: /^\/documents\/file\/([\w-]+)\/?$/,
  meeting: /^\/calendar\/meeting\/([\w-]+)\/?$/,
  project: /^\/projects\/([\w-]+)\/?$/,
};

/** The DALI OS item a posted URL opens, or null for any other page or host. */
export function parseLinkTarget(rawUrl: string, origin: string): LinkTarget | null {
  let url: URL;
  try {
    url = new URL(rawUrl.replaceAll("&amp;", "&"));
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin) return null;
  const idFor = (kind: keyof typeof PATHS) => PATHS[kind].exec(url.pathname)?.[1];

  for (const kind of ["document", "whiteboard", "slides", "file"] as const) {
    const id = idFor(kind);
    if (id) return { kind, id };
  }
  const meeting = idFor("meeting");
  if (meeting) {
    return { kind: "meeting", id: meeting, occurrence: parseOccurrenceParam(url.searchParams.get("occurrence")) };
  }
  const project = idFor("project");
  if (!project) return null;
  const task = url.searchParams.get("task");
  return task ? { kind: "task", id: task, projectId: project } : { kind: "project", id: project };
}

export function linkTargetPath(target: LinkTarget): string {
  switch (target.kind) {
    case "document":
      return `/documents/${target.id}`;
    case "whiteboard":
    case "slides":
      return `/${target.kind}/${target.id}`;
    case "file":
      return `/documents/file/${target.id}`;
    case "meeting":
      return target.occurrence
        ? meetingOccurrenceHref(target.id, target.occurrence.toISOString())
        : `/calendar/meeting/${target.id}`;
    case "project":
      return `/projects/${target.id}`;
    case "task":
      return `/projects/${target.projectId}?tab=progress&task=${target.id}`;
  }
}
