import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Markdown } from "~/components/Markdown";
import { SectionHeading } from "~/components/SectionHeading";
import { DocEditor } from "~/components/doc/DocEditor";
import type { DocBlock, DocEditorInstance } from "~/components/doc/schema/build";
import type { DocCollabConfig, DocSyncState } from "~/components/doc/types";
import { blockOwnText } from "~/components/doc/schema/configs";
import { EditorBar } from "~/components/shell/EditorBar";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import type { LoaderData } from "~/projects/components/detail/types";
import { projectAboutRoomName } from "~/collab/roomName";
import { SECTION } from "./section";

export type AboutCollab = Omit<DocCollabConfig, "documentName" | "seedContent">;

const STARTERS = ["How we work", "Words we use", "This term"];

function headingsIn(blocks: DocBlock[]): string[] {
  return blocks.filter((b) => b.type === "heading").map((b) => blockOwnText(b).trim().toLowerCase());
}

/** Adds the heading and an empty line below it, and puts the cursor there. */
function addStarter(editor: DocEditorInstance, title: string) {
  const last = editor.document[editor.document.length - 1]!;
  const lastIsEmpty = last.type === "paragraph" && Array.isArray(last.content) && last.content.length === 0;
  const added = editor.insertBlocks(
    [{ type: "heading", props: { level: 2 }, content: title }, { type: "paragraph" }],
    last,
    "after",
  );
  if (lastIsEmpty) editor.removeBlocks([last]);
  editor.setTextCursorPosition(added[1]!, "start");
  editor.focus();
}

function Editor({
  projectId,
  collab,
  editing,
  sharedWithPartner,
  onSync,
}: {
  projectId: string;
  collab: AboutCollab;
  editing: boolean;
  sharedWithPartner: boolean;
  onSync: (state: DocSyncState) => void;
}) {
  const [editor, setEditor] = useState<DocEditorInstance | null>(null);
  const [headings, setHeadings] = useState<string[] | null>(null);
  const left = STARTERS.filter((s) => !headings?.includes(s.toLowerCase()));
  return (
    <>
      <DocEditor
        features={{ images: true, tables: true }}
        density="compact"
        className="dali-doc--card"
        aiEnabled
        editable={editing}
        ariaLabel="About"
        collab={{ ...collab, documentName: projectAboutRoomName(projectId) }}
        placeholder="What the project is and who it is for"
        onEditorReady={setEditor}
        onChange={(blocks) => setHeadings(headingsIn(blocks))}
        onSyncStateChange={onSync}
      />
      {editing && (
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-3">
          {editor && left.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Add a section</span>
              {left.map((title) => (
                <Button key={title} variant="secondary" size="sm" onClick={() => addStarter(editor, title)}>
                  <Plus className="size-icon-sm" aria-hidden />
                  {title}
                </Button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {sharedWithPartner ? "Everyone in the lab and the partner can read this." : "Everyone in the lab can read this."}
          </p>
        </div>
      )}
    </>
  );
}

export function About({
  project,
  canEdit,
  collab,
  className,
}: {
  project: LoaderData["project"];
  canEdit: boolean;
  collab: AboutCollab | null;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState(false);
  const [sync, setSync] = useState<DocSyncState>();
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading
        title="About"
        actions={
          canEdit && (
            <Button
              variant="secondary"
              size="sm"
              aria-label={editing ? undefined : "Edit About"}
              disabledReason={!collab && "Sign in again to edit this."}
              onClick={() => {
                setOpened(true);
                setEditing(!editing);
              }}
            >
              {!editing && <Pencil className="size-icon-sm" aria-hidden />}
              {editing ? "Done" : "Edit"}
            </Button>
          )
        }
      />
      {editing && sync && <EditorBar save={sync} />}
      <Card className="p-4">
        {opened && canEdit && collab ? (
          <Editor
            projectId={project.id}
            collab={collab}
            editing={editing}
            sharedWithPartner={project.partners.some((p) => !p.endedAt)}
            onSync={setSync}
          />
        ) : project.description ? (
          <div className="max-w-reading">
            <Markdown>{project.description}</Markdown>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No description yet.</p>
        )}
      </Card>
    </section>
  );
}
