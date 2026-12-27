import { useRef, useState } from "react";
import { Form, useLoaderData } from "react-router";
import { Plus } from "lucide-react";
import type { loader } from "~/hiring/routes/confidentiality-agreements.$id";
import { DocEditor } from "~/components/doc";
import { useLeaveGuard } from "~/components/leave-guard";
import { useDialog } from "~/components/ui/dialog";
import { DISCARD_CHANGES } from "~/components/ui/dialog-context";
import { ManagedEditorShell } from "~/components/editor/ManagedEditorShell";
import { SectionHeading } from "~/components/SectionHeading";
import { VersionList, nextVersionNumber } from "~/hiring/components/VersionList";
import { isEmptyBody } from "~/lib/signing-fields";
import { formatDateTime, fullName, UNKNOWN_LABEL } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function ConfidentialityAgreementDetail() {
  const { agreement, canEdit } = useLoaderData<typeof loader>();
  const tz = useUserTimeZone();
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(agreement.versions[0]?.id ?? null);
  const [drafting, setDrafting] = useState(false);
  const selected = agreement.versions.find((v) => v.id === selectedVersionId) ?? agreement.versions[0] ?? null;
  const [draftBody, setDraftBody] = useState<unknown>(selected?.body ?? []);

  const [dirty, setDirty] = useState(false);
  const untouched = useRef("");
  const dialog = useDialog();
  useLeaveGuard({
    dirty: () => dirty,
    blocks: ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname,
  });

  const startDraft = () => {
    const body = selected?.body ?? [];
    untouched.current = JSON.stringify(body);
    setDraftBody(body);
    setDrafting(true);
  };
  const stopDrafting = () => {
    setDrafting(false);
    setDirty(false);
  };
  const dropDraft = async () => {
    if (dirty && !(await dialog.confirm(DISCARD_CHANGES))) return false;
    stopDrafting();
    return true;
  };
  const newVersion = canEdit && (
    <Button onClick={startDraft}>
      <Plus className="size-icon" />
      New version
    </Button>
  );

  return (
    <ManagedEditorShell
      name={agreement.name}
      rename={canEdit ? { name: agreement.name, renameIntent: "rename" } : undefined}
      isDrafting={drafting}
      primaryAction={!drafting && selected && newVersion}
      versionSidebar={
        <VersionList
          versions={agreement.versions}
          selectedId={selected?.id ?? null}
          drafting={drafting}
          onSelect={async (id) => {
            if (await dropDraft()) setSelectedVersionId(id);
          }}
        />
      }
    >
      {drafting ? (
        <Form
          method="post"
          className="overflow-hidden rounded-os-card border border-border bg-card"
          onSubmit={() => {
            setSelectedVersionId(null);
            stopDrafting();
          }}
        >
          <input type="hidden" name="intent" value="create-version" />
          <input type="hidden" name="body" value={JSON.stringify(draftBody)} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
            <h2 className="text-base font-semibold text-foreground">Version {nextVersionNumber(agreement.versions)}</h2>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => void dropDraft()}>
                Cancel
              </Button>
              <Button type="submit" disabledReason={isEmptyBody(draftBody) && "Write the agreement first."}>
                Save version
              </Button>
            </div>
          </div>
          <DocEditor
            features="agreement"
            signing={{ mode: "author" }}
            initialContent={draftBody}
            onEditorReady={(editor) => {
              untouched.current = JSON.stringify(editor.document);
            }}
            onChange={(body: unknown) => {
              setDraftBody(body);
              setDirty(JSON.stringify(body) !== untouched.current);
            }}
            placeholder="Write the confidentiality agreement"
            className="py-2"
          />
        </Form>
      ) : selected ? (
        <div className="overflow-hidden rounded-os-card border border-border bg-card">
          <div className="border-b border-border p-6">
            <SectionHeading title={`Version ${selected.versionNumber}`} />
            <p className="text-sm text-muted-foreground">
              Saved {formatDateTime(selected.createdAt, tz)} by{" "}
              {(selected.createdBy && fullName(selected.createdBy)) || UNKNOWN_LABEL}
            </p>
          </div>
          {isEmptyBody(selected.body) ? (
            <p className="p-6 text-sm text-muted-foreground">This version has no content.</p>
          ) : (
            <DocEditor
              key={selected.id}
              features="agreement"
              editable={false}
              initialContent={selected.body}
              signing={{ mode: "view" }}
              className="py-4"
            />
          )}
        </div>
      ) : (
        <EmptyState art="signed-page" title="No versions yet" actions={newVersion}>
          Hiring staff sign the latest version before they see applications.
        </EmptyState>
      )}
    </ManagedEditorShell>
  );
}
