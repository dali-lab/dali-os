import { type ComponentProps, useEffect, useState } from "react";
import { DocEditor, countWords } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";

type DocContent = ComponentProps<typeof DocEditor>["initialContent"];

export function MaterialPageBody({
  pageId,
  studentEditable,
  content,
  collabToken,
  userName,
}: {
  pageId: string;
  studentEditable: boolean;
  /** Block JSON for a read-only material; null for a shared doc (edited live). */
  content: DocContent;
  collabToken: string | null;
  userName: string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (studentEditable) {
    if (!collabToken) {
      return (
        <p className="text-sm text-muted-foreground italic">
          Sign in again to open this shared doc.
        </p>
      );
    }
    return (
      <div className="rounded-os-card bg-os-card p-2 border border-os-container">
        <p className="px-2 pb-1 pt-1 text-xs text-muted-foreground">
          Shared doc. Everyone enrolled can edit, and changes save automatically.
        </p>
        {/* The collab editor can't render on the server, so gate on mount. */}
        {mounted ? (
          <PresenceProvider pageId={`doc:${pageId}`} token={collabToken} userName={userName}>
            <DocEditor
              features="notes"
              collab={{
                documentName: `doc:${pageId}:body`,
                token: collabToken,
                userName,
              }}
              placeholder="Start writing together…"
              className="rounded-md border border-border"
            />
          </PresenceProvider>
        ) : (
          <div className="h-40 animate-pulse rounded-md border border-border bg-muted/30" />
        )}
      </div>
    );
  }

  return (
    <div className="rounded-os-card bg-os-card p-5 border border-os-container">
      {countWords(content) === 0 ? (
        <p className="text-sm text-muted-foreground italic">Nothing written here yet.</p>
      ) : (
        // "document" so nothing a page-doc can hold gets schema-stripped.
        <DocEditor features="document" editable={false} initialContent={content} />
      )}
    </div>
  );
}
