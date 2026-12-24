import { useMemo, useState } from "react";
import { Combobox, type SelectOption } from "~/components/ui/floating";
import { useSelectTriggerClass } from "~/components/ui/floating/os-styles";
import { SearchInput } from "~/components/ui/SearchInput";
import { buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { isSearchableQuery, useLabMemberSearch } from "./member-search";
import { formatClock, speakerLabelFor } from "./transcript";
import type { UseMeetingRecording } from "./use-meeting-recording";
import { TextInput } from "~/components/ui/TextInput";

const SOMEONE_ELSE = "__other__";
const SAME_AS_PREFIX = "__same_as__:";

function lineCountFor(lines: UseMeetingRecording["lines"], speakerKey: string): number {
  return lines.filter((l) => l.speaker === speakerKey).length;
}

function lineCountLabel(count: number): string {
  return `${count} line${count === 1 ? "" : "s"}`;
}

/**
 * The rail's transcript region (specs/archive/meeting-recording-rail.md "Rail
 * layout"): speaker chips pinned at the top, a search filter, and the
 * `[mm:ss] Label: text` lines, full height below whatever state body
 * preceded it. Each chip is a Combobox over the occurrence roster, then
 * (typing 2+ chars) any lab member found via the mentions-search endpoint,
 * then "Someone else…", which reveals an inline text field under the chip
 * with Save — replacing the old dialog.choice + dialog.prompt pair and the
 * roster-only Select that left a chip a dead end once the roster was empty.
 */
export function RecordingTranscript({ rec }: { rec: UseMeetingRecording }) {
  const [query, setQuery] = useState("");

  const highlightedLine = rec.highlightLineIndex >= 0 ? rec.sortedLines[rec.highlightLineIndex] : null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rec.sortedLines;
    return rec.sortedLines.filter(
      (l) =>
        l.text.toLowerCase().includes(q) ||
        speakerLabelFor(l, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames).toLowerCase().includes(q),
    );
  }, [query, rec.sortedLines, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {rec.speakerKeys.length > 0 && (
        <div className="flex flex-wrap items-start gap-1.5">
          {rec.speakerKeys.map((key) => (
            <SpeakerChip key={key} speakerKey={key} rec={rec} />
          ))}
        </div>
      )}
      <SearchInput
        size="sm"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search transcript"
        aria-label="Search transcript"
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl bg-os-raised px-3 py-2 text-sm leading-relaxed border border-os-container">
        {filtered.length === 0 ? (
          <p className="text-muted-foreground">No lines match.</p>
        ) : (
          filtered.map((l, i) => (
            // Who and when over what was said; each line rises in, the first
            // few staggered so a loaded transcript opens like a list, not a block.
            <div
              key={i}
              data-testid="transcript-line"
              style={{ animationDelay: `${Math.min(i, 8) * 25}ms` }}
              className={cn(
                "os-enter-rise -mx-1 rounded px-1 py-1.5 text-foreground",
                l === highlightedLine && "bg-os-accent/15",
              )}
            >
              <p
                ref={l === highlightedLine ? rec.highlightLineRef : undefined}
                className="flex scroll-mt-2 items-baseline gap-2 text-xs"
              >
                <span className="font-semibold text-foreground">
                  {speakerLabelFor(l, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames)}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">{formatClock(l.at)}</span>
              </p>
              <p className="mt-0.5 text-sm leading-[21px]">{l.text}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function SpeakerChip({ speakerKey, rec }: { speakerKey: string; rec: UseMeetingRecording }) {
  const triggerClass = useSelectTriggerClass();
  const line = rec.lines.find((l) => l.speaker === speakerKey);
  const label = line ? speakerLabelFor(line, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames) : speakerKey;
  const lineCount = lineCountFor(rec.lines, speakerKey);
  const [editingOther, setEditingOther] = useState(false);
  const [otherText, setOtherText] = useState("");
  const { query, setQuery, results } = useLabMemberSearch();

  if (!rec.canEdit) {
    return (
      <span className="rounded-full bg-os-container px-2 py-0.5 text-xs">
        {label} · {lineCountLabel(lineCount)}
      </span>
    );
  }

  const assigned = rec.speakers[speakerKey];
  const rosterOptions: SelectOption[] = rec.roster.map((r) => ({
    value: r.userId,
    label: r.name,
    description: "In this meeting",
  }));
  const searchOptions: SelectOption[] = results
    .filter((m) => !rec.roster.some((r) => r.userId === m.id))
    .map((m) => ({ value: m.id, label: m.name }));
  // Merging two speakers (Fix 3): every OTHER speaker in this recording that
  // already has an assignment, so a mis-split voice can be folded into the
  // one it belongs to instead of renamed separately.
  const sameAsOptions: SelectOption[] = rec.speakerKeys
    .filter((k) => k !== speakerKey && rec.speakers[k])
    .map((k) => {
      const otherLine = rec.lines.find((l) => l.speaker === k);
      const otherLabel = otherLine
        ? speakerLabelFor(otherLine, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames)
        : k;
      return { value: `${SAME_AS_PREFIX}${k}`, label: `Same as ${otherLabel}` };
    });
  const options: SelectOption[] = [
    ...rosterOptions,
    ...searchOptions,
    ...sameAsOptions,
    { value: SOMEONE_ELSE, label: "Someone else…" },
  ];
  const value = options.some((o) => o.value === assigned) ? assigned! : "";

  function handleChange(next: string) {
    if (next === SOMEONE_ELSE) {
      setEditingOther(true);
      return;
    }
    setEditingOther(false);
    if (next.startsWith(SAME_AS_PREFIX)) {
      const otherKey = next.slice(SAME_AS_PREFIX.length);
      const otherValue = rec.speakers[otherKey];
      if (!otherValue) return;
      const otherLine = rec.lines.find((l) => l.speaker === otherKey);
      const otherLabel = otherLine
        ? speakerLabelFor(otherLine, rec.speakerCounts, rec.speakers, rec.roster, rec.speakerNames)
        : otherValue;
      void rec.setSpeaker(speakerKey, otherValue, otherLabel);
      return;
    }
    const picked = rec.roster.find((r) => r.userId === next) ?? results.find((m) => m.id === next);
    void rec.setSpeaker(speakerKey, next, picked?.name);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <Combobox
          value={value}
          onChange={handleChange}
          onQueryChange={setQuery}
          options={options}
          placeholder={label}
          ariaLabel={`Rename ${label}`}
          emptyLabel={isSearchableQuery(query) ? "No matches" : "Type to search lab members"}
          className={triggerClass}
        />
        <span className="text-[11px] text-muted-foreground">{lineCountLabel(lineCount)}</span>
      </div>
      {editingOther && (
        <div className="flex items-center gap-1">
          <TextInput
            size="sm"
            autoFocus
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            placeholder="e.g. a guest"
            className="w-28 px-2 py-1 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              if (!otherText.trim()) return;
              void rec.setSpeaker(speakerKey, otherText.trim());
              setEditingOther(false);
              setOtherText("");
            }}
            className={buttonClasses("secondary", "sm")}
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
