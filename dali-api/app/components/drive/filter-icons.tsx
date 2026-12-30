import {
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FileText,
  Folder,
  FolderKanban,
  GraduationCap,
  HardDrive,
  NotebookPen,
  Paperclip,
  Presentation,
  Shapes,
  Shield,
  Users,
} from "lucide-react";

const TYPE_ICONS = {
  doc: FileText,
  notebook: NotebookPen,
  whiteboard: Shapes,
  slides: Presentation,
  file: Paperclip,
  form: ClipboardList,
  folder: Folder,
  agreement: FileSignature,
  rubric: ClipboardCheck,
};

const SPACE_ICONS = {
  mine: HardDrive,
  lab: Users,
  core: Shield,
  projects: FolderKanban,
  education: GraduationCap,
};

const CLASS = "size-icon shrink-0 text-muted-foreground";

/** The icon for a type of Drive item in a filter. */
export function driveTypeIcon(type: keyof typeof TYPE_ICONS) {
  const Icon = TYPE_ICONS[type];
  return <Icon className={CLASS} aria-hidden />;
}

/** The icon for a Drive space in a filter, as in the list of spaces. */
export function driveSpaceIcon(space: keyof typeof SPACE_ICONS) {
  const Icon = SPACE_ICONS[space];
  return <Icon className={CLASS} aria-hidden />;
}
