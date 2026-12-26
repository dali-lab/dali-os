import { useEffect, useMemo, useRef, useState } from "react";
import { Checkbox } from "~/components/ui/Checkbox";
import { Radio } from "~/components/ui/Radio";
import { Segmented } from "~/components/ui/Segmented";
import { Popover } from "~/components/ui/floating";
import { NotebookPicker } from "~/components/notebooks/NotebookPicker";
import { NoteFaces, type NoteFace } from "~/calendar/components/NoteFaces";
import { fetchDefaultNotebook, inviteOf, inviteSpaceOf, type DefaultNotebookResult } from "~/calendar/components/meeting-note";
import {
  displayPath,
  invitedPersonIds,
  noteAudienceShowsFaces,
  noteAudienceSentence,
  noteSavedIn,
} from "~/calendar/components/note-audience";
import type { MeetingNoteController, FilingSuggestionInput } from "~/calendar/components/MeetingNoteFields";
import type { NoteSpace } from "~/calendar/components/meeting-note";

export const AUDIENCE_HELPER = "People added to the invite later can open it too. People removed can't open it any more.";

export function whiteboardLine(notesOn: boolean, spaceLabel: string): string {
  return notesOn ? "Open to the same people as the notes." : `Saved in ${spaceLabel} › Meetings.`;
}

type ChangeProps = {
  note: MeetingNoteController;
  meetingId: string | null;
  meetingTitle: string;
  inviteSpace: NoteSpace;
};

function ChangeNotebook({ note, meetingId, meetingTitle, inviteSpace }: ChangeProps) {
  const { place, audience, newPath } = note.state;
  const [browsing, setBrowsing] = useState(place?.kind === "existing" && !note.state.auto);
  const isNew = place?.kind === "new";
  const general = isNew && place.space.workspaceType === "Lab" && !place.space.core;
  return (
    <Popover
      ariaLabel="Where the notes are saved"
      trigger={
        <button type="button" className="shrink-0 text-sm font-semibold text-os-accent-ink hover:text-os-accent-hover">
          Change
        </button>
      }
      panelClassName="w-[22rem] max-w-[85vw] rounded-xl border border-border bg-popover p-3 shadow-lg"
    >
      {(close) => (
        <div className="space-y-3">
          <div className="space-y-2">
            <Radio
              name="meeting-note-where"
              checked={isNew && !browsing}
              onChange={() => {
                setBrowsing(false);
                note.startNewForMeeting(inviteSpace, meetingTitle);
              }}
              label="A new notebook for this meeting"
              description={displayPath(newPath ?? inviteSpace.label)}
            />
            <Radio
              name="meeting-note-where"
              checked={browsing || place?.kind === "existing"}
              onChange={() => setBrowsing(true)}
              label="Add to a notebook that already exists"
            />
          </div>
          {browsing && (
            <div className="max-h-64 overflow-y-auto">
              <NotebookPicker
                variant="panel"
                open
                fileable
                meetingId={meetingId}
                onClose={close}
                onPick={(picked) => {
                  note.pickNotebook(picked);
                  close();
                }}
              />
            </div>
          )}
          {!browsing && general && (
            <div className="space-y-2">
              <Segmented
                ariaLabel="Who can open the notes"
                fullWidth
                value={audience ?? "invitees"}
                onChange={note.setAudience}
                options={[
                  { value: "invitees", label: "Only the people invited" },
                  { value: "lab", label: "Everyone in the lab" },
                ]}
              />
              <p className="text-xs text-muted-foreground">{AUDIENCE_HELPER}</p>
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}

export function SimpleMeetingNoteFields({
  note,
  surface,
  meetingTitle = "",
  meetingId = null,
  suggest,
  people = [],
  guestCount = 0,
}: {
  note: MeetingNoteController;
  surface: "create" | "note";
  meetingTitle?: string;
  meetingId?: string | null;
  suggest?: FilingSuggestionInput;
  /** Everyone the form can name, to draw faces for the invited. */
  people?: NoteFace[];
  guestCount?: number;
}) {
  const { state } = note;
  const invitedGroups = suggest?.invitedGroups ?? [];
  const scopeGroupId = suggest?.scopeGroupId ?? null;
  const invite = inviteOf(invitedGroups);
  const inviteSpace = inviteSpaceOf(invitedGroups);
  const title = meetingTitle.trim();
  const [defaultError, setDefaultError] = useState(false);

  useEffect(() => {
    if (title) note.prefillTitle(title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);

  const manual = state.place !== null && !state.auto;
  const latest = useRef({ inviteSpace, title });
  latest.current = { inviteSpace, title };
  useEffect(() => {
    if (!state.enabled || manual || state.dismissed) return;
    let cancelled = false;
    setDefaultError(false);
    fetchDefaultNotebook({ meetingId, scopeGroupId, invite })
      .then((def: DefaultNotebookResult) => {
        if (!cancelled) note.applySimpleDefault(def, latest.current.inviteSpace, latest.current.title);
      })
      .catch(() => {
        if (!cancelled) setDefaultError(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.enabled, manual, state.dismissed, meetingId, scopeGroupId, invite.projectId, invite.coreInvited, inviteSpace.label, inviteSpace.core]);

  const ids = useMemo(
    () => invitedPersonIds(suggest?.viewerId, suggest?.attendeeIds ?? []),
    [suggest?.viewerId, suggest?.attendeeIds],
  );
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const faces = ids.flatMap((id) => byId.get(id) ?? []);
  const sentence = noteAudienceSentence(state, { peopleCount: ids.length, guestCount });
  const saved = noteSavedIn(state);

  const block = state.enabled && (
    <div className="mt-2.5 space-y-2 rounded-os-item bg-card p-3" data-testid="note-audience">
      {sentence && (
        <>
          <div className="flex items-center gap-2.5">
            {noteAudienceShowsFaces(state) && <NoteFaces people={faces} total={ids.length} />}
            <p className="min-w-0 grow text-sm text-foreground">{sentence}</p>
            <ChangeNotebook note={note} meetingId={meetingId} meetingTitle={title} inviteSpace={inviteSpace} />
          </div>
          {saved && <p className="text-xs text-muted-foreground">Saved in {saved}.</p>}
        </>
      )}
      {!sentence && !defaultError && <p className="text-xs text-muted-foreground">Finding where the notes go.</p>}
      {defaultError && <p className="text-xs text-destructive">Couldn't work out where the notes go. Try again.</p>}
    </div>
  );

  if (surface === "note") return <div>{block}</div>;

  return (
    <div className="space-y-3">
      <div>
        <Checkbox
          tone="os"
          checked={state.enabled}
          onChange={(e) => note.setEnabled(e.target.checked)}
          label="Meeting notes"
          description="A page each week, on this meeting and in Drive."
        />
        {block}
      </div>
      <Checkbox
        tone="os"
        checked={state.whiteboard}
        onChange={(e) => note.setWhiteboard(e.target.checked)}
        label="Whiteboard"
        description={whiteboardLine(state.enabled, inviteSpace.label)}
      />
    </div>
  );
}
