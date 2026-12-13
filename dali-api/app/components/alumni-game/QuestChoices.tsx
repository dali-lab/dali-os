import { useEffect, useState, type ReactNode } from "react";
import {
  ROLE_SKIP_LABEL,
  classYearChoices,
  confirmLabel,
  isChoiceFieldKey,
  isRecordConfirmKey,
  type ChoiceFieldKey,
  type QuestFieldKey,
  type QuestionContext,
  type RolesRound,
} from "~/alumni/lib/quest";
import { ASK_ME_ABOUT_SUGGESTIONS, DIETARY_OPTIONS, parseDietary } from "~/alumni/lib/alumni-onboarding";
import { OPEN_TO_CHOICES } from "~/members/lib/open-to";
import { MAX_ASK_ME_ABOUT, MAX_ASK_ME_ABOUT_LENGTH } from "~/members/lib/profile-limits";
import { usePlaceSearch } from "~/members/lib/use-place-search";
import type { LegacyProject, RoleOption } from "~/members/lib/legacy-roles.server";
import { TextInput } from "~/components/ui/TextInput";
import { birthdayTextToIso, formatBirthdayDigits, isoToBirthdayText } from "~/lib/birthday";


export const QUEST_CHOICE_ARM_MS = 400;

export const BIRTHDAY_RETRY_REPLY = "hmm, that date doesn't look right.  MM/DD/YYYY works, like 04/18/2001";

export type ChoiceValue = Record<string, unknown>;

export type QuestChoicesProps = {
  field: QuestFieldKey;
  ctx?: QuestionContext;
  busy: boolean;
  awaitingCode: string | null;
  round: RolesRound | null;
  onAttach?: () => void;
  onChoose: (field: ChoiceFieldKey, value: ChoiceValue, roleLabel?: string) => void;
  onConfirmCode: (address: string, code: string) => void;
  onResendCode?: (address: string) => void;
  onTypeInstead: (you: string, tim: string) => void;
  onNote?: (you: string, tim: string) => void;
  onSkip?: () => void;
};

const PICKER_FIELDS: readonly string[] = [
  "name",
  "email",
  "classYear",
  "currentLocation",
  "hometown",
  "history",
  "askMeAbout",
  "birthday",
  "dietaryRestrictions",
  "openTo",
];

export function hasChoiceUi(field: QuestFieldKey, ctx?: QuestionContext): field is ChoiceFieldKey {
  if (!isChoiceFieldKey(field)) return false;
  if (PICKER_FIELDS.includes(field)) return true;
  return isRecordConfirmKey(field) && Boolean(ctx?.record?.[field]);
}

function Choice({
  children,
  onClick,
  disabled,
  pressed,
  primary,
  muted,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  primary?: boolean;
  muted?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      className={muted ? "ag-choice ag-choice-muted" : "ag-choice"}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      data-primary={primary ? "true" : undefined}
    >
      {children}
    </button>
  );
}

function CodeForm({ address, busy, onConfirm }: { address: string; busy: boolean; onConfirm: (code: string) => void }) {
  const [code, setCode] = useState("");
  return (
    <form
      className="ag-phone-input"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(code);
      }}
    >
      <TextInput
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="6-digit code"
        aria-label={`Code sent to ${address}`}
        autoFocus
      />
      <button type="submit" disabled={busy || code.length !== 6}>
        Send
      </button>
    </form>
  );
}

function PlacePicker({
  busy,
  initial = "",
  label = "Search for a city",
  onPick,
}: {
  busy: boolean;
  initial?: string;
  label?: string;
  onPick: (id: number, label: string) => void;
}) {
  const { places, query, search } = usePlaceSearch();
  const [seeded, setSeeded] = useState(false);
  if (!seeded && initial) {
    setSeeded(true);
    search(initial);
  }
  return (
    <>
      <div className="ag-phone-input">
        <TextInput
          value={query}
          autoComplete="off"
          onChange={(e) => search(e.target.value)}
          placeholder="Search for a city"
          aria-label={label}
          autoFocus
        />
      </div>
      <div className="ag-choices-column">
        {places.slice(0, 5).map((p) => (
          <button
            key={p.geonameId}
            type="button"
            className="ag-choice ag-choice-city"
            disabled={busy}
            onClick={() => onPick(p.geonameId, p.label)}
          >
            {p.name}
            <small>{[p.region, p.country].filter(Boolean).join(", ")}</small>
          </button>
        ))}
      </div>
    </>
  );
}

function TopicPicker({
  busy,
  initial = [],
  onDone,
}: {
  busy: boolean;
  initial?: string[];
  onDone: (items: string[]) => void;
}) {
  const [options, setOptions] = useState<string[]>([
    ...ASK_ME_ABOUT_SUGGESTIONS,
    ...initial.filter((t) => !(ASK_ME_ABOUT_SUGGESTIONS as readonly string[]).includes(t)),
  ]);
  const [selected, setSelected] = useState<string[]>(initial);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const toggle = (t: string) =>
    setSelected((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < MAX_ASK_ME_ABOUT ? [...cur, t] : cur));
  function addOwn() {
    const t = draft.trim().slice(0, MAX_ASK_ME_ABOUT_LENGTH);
    if (!t) return;
    if (!options.includes(t)) setOptions((cur) => [...cur, t]);
    setSelected((cur) => (cur.includes(t) || cur.length >= MAX_ASK_ME_ABOUT ? cur : [...cur, t]));
    setDraft("");
    setAdding(false);
  }
  return (
    <>
      <div className="ag-choices-scroll">
        <div className="ag-choices-list">
          {options.map((t) => (
            <Choice key={t} pressed={selected.includes(t)} onClick={() => toggle(t)}>
              {t}
            </Choice>
          ))}
        </div>
      </div>
      {adding ? (
        <form
          className="ag-phone-input"
          onSubmit={(e) => {
            e.preventDefault();
            addOwn();
          }}
        >
          <TextInput
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_ASK_ME_ABOUT_LENGTH}
            placeholder="A topic"
            aria-label="A topic"
            autoComplete="off"
            autoFocus
          />
          <button type="submit" disabled={draft.trim() === ""}>
            Add
          </button>
        </form>
      ) : null}
      <div className="ag-choices-pinned">
        <Choice muted onClick={() => setAdding((v) => !v)}>
          + add your own
        </Choice>
        <Choice primary disabled={busy || selected.length === 0} onClick={() => onDone(selected)}>
          {`done (${selected.length})`}
        </Choice>
      </div>
    </>
  );
}

function BirthdayPicker({
  busy,
  initial = "",
  onDone,
  onInvalid,
}: {
  busy: boolean;
  initial?: string;
  onDone: (v: ChoiceValue) => void;
  onInvalid?: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const iso = birthdayTextToIso(text);
  return (
    <form
      className="ag-phone-input"
      onSubmit={(e) => {
        e.preventDefault();
        if (!iso) {
          if (text.trim() !== "") onInvalid?.(text.trim());
          return;
        }
        const [year, month, day] = iso.split("-").map(Number);
        onDone({ month, day, year });
      }}
    >
      <TextInput
        value={text}
        onChange={(e) => {
          const parsed = birthdayTextToIso(e.target.value);
          setText(parsed ? isoToBirthdayText(parsed) : formatBirthdayDigits(e.target.value));
        }}
        inputMode="numeric"
        autoComplete="bday"
        placeholder="MM/DD/YYYY"
        maxLength={10}
        aria-label="Birthday"
        aria-invalid={(text.replace(/\D/g, "").length === 8 && !iso) || undefined}
        autoFocus
      />
      <button type="submit" disabled={busy || text.trim() === ""}>
        Send
      </button>
    </form>
  );
}

function OpenToPicker({
  busy,
  initial,
  onDone,
}: {
  busy: boolean;
  initial?: Partial<Record<string, boolean>>;
  onDone: (v: ChoiceValue) => void;
}) {
  const [on, setOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(OPEN_TO_CHOICES.map((c) => [c.key, initial?.[c.key] === true])),
  );
  return (
    <>
      <div className="ag-choices-scroll">
        <div className="ag-choices-column">
          {OPEN_TO_CHOICES.map((c) => (
            <button
              key={c.key}
              type="button"
              className="ag-choice"
              aria-pressed={on[c.key]}
              onClick={() => setOn((cur) => ({ ...cur, [c.key]: !cur[c.key] }))}
            >
              <span className="ag-choice-row">
                <span>{c.title}</span>
                <span>{on[c.key] ? "on" : "off"}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="ag-choices-pinned">
        <Choice primary disabled={busy} onClick={() => onDone({ ...on })}>
          {Object.values(on).some(Boolean) ? "done" : "none for now"}
        </Choice>
      </div>
    </>
  );
}

function DietaryPicker({
  busy,
  initial,
  onDone,
}: {
  busy: boolean;
  initial: string;
  onDone: (items: string[]) => void;
}) {
  const parsed = parseDietary(initial);
  const [chips, setChips] = useState<string[]>(parsed.chips);
  const [other, setOther] = useState(parsed.other);
  const [adding, setAdding] = useState(parsed.other !== "");
  const toggle = (option: string) =>
    setChips((cur) => {
      if (option === "None") return cur.includes("None") ? [] : ["None"];
      const rest = cur.filter((c) => c !== "None");
      return rest.includes(option) ? rest.filter((c) => c !== option) : [...rest, option];
    });
  const items = chips.includes("None") ? ["None"] : [...chips, ...(other.trim() ? [other.trim()] : [])];
  return (
    <>
      <div className="ag-choices-scroll">
        <div className="ag-choices-list">
          {DIETARY_OPTIONS.map((o) => (
            <Choice key={o} pressed={chips.includes(o)} onClick={() => toggle(o)}>
              {o}
            </Choice>
          ))}
        </div>
      </div>
      {adding ? (
        <div className="ag-phone-input">
          <TextInput
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="Something else"
            aria-label="Something else"
            autoComplete="off"
            disabled={chips.includes("None")}
            autoFocus
          />
        </div>
      ) : null}
      <div className="ag-choices-pinned">
        <Choice muted disabled={chips.includes("None")} onClick={() => setAdding((v) => !v)}>
          something else
        </Choice>
        <Choice primary disabled={busy || items.length === 0} onClick={() => onDone(items)}>
          {`done (${items.length})`}
        </Choice>
      </div>
    </>
  );
}

function OverallRolesPicker({
  round,
  busy,
  onDone,
}: {
  round: Extract<RolesRound, { phase: "overall" }>;
  busy: boolean;
  onDone: (ids: string[], labels: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(round.selected);
  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const labels = round.options.filter((o) => selected.includes(o.id)).map((o) => o.label);
  return (
    <>
      <div className="ag-choices-scroll">
        <div className="ag-choices-list">
          {round.core ? (
            <Choice pressed disabled>
              Core
            </Choice>
          ) : null}
          {round.options.map((o) => (
            <Choice
              key={o.id}
              pressed={selected.includes(o.id)}
              disabled={round.fixed.includes(o.id)}
              onClick={() => toggle(o.id)}
            >
              {o.label}
            </Choice>
          ))}
        </div>
      </div>
      <div className="ag-choices-pinned">
        <Choice primary disabled={busy} onClick={() => onDone(selected, labels)}>
          {`done (${selected.length})`}
        </Choice>
      </div>
    </>
  );
}

function ProjectRolePicker({
  round,
  busy,
  onPick,
  onSkip,
}: {
  round: Extract<RolesRound, { phase: "project" }>;
  busy: boolean;
  onPick: (project: LegacyProject, option: RoleOption) => void;
  onSkip: (project: LegacyProject) => void;
}) {
  const [all, setAll] = useState(false);
  const project = round.projects[0];
  const options = all ? round.allOptions : round.options;
  return (
    <>
      <p className="ag-choices-label">{`${round.total - round.projects.length + 1} of ${round.total}`}</p>
      <div className="ag-choices-scroll">
        <div className="ag-choices-list">
          {options.map((o) => (
            <Choice key={o.id} disabled={busy} onClick={() => onPick(project, o)}>
              {o.label}
            </Choice>
          ))}
        </div>
      </div>
      <div className="ag-choices-pinned">
        {all || round.allOptions.length === round.options.length ? null : (
          <Choice muted disabled={busy} onClick={() => setAll(true)}>
            something else
          </Choice>
        )}
        <Choice muted disabled={busy} onClick={() => onSkip(project)}>
          {ROLE_SKIP_LABEL}
        </Choice>
      </div>
    </>
  );
}

function RecordConfirm({
  value,
  busy,
  onYes,
  onNo,
}: {
  value: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="ag-choices-list">
      <Choice primary disabled={busy} onClick={onYes}>
        {confirmLabel(value)}
      </Choice>
      <Choice disabled={busy} onClick={onNo}>
        that's not right
      </Choice>
    </div>
  );
}

const NOT_RIGHT_REPLY = "no problem!  what should it say?";

export function QuestChoices(props: QuestChoicesProps) {
  const { field, ctx, awaitingCode, round, onChoose, onConfirmCode, onResendCode, onTypeInstead, onNote, onSkip, onAttach } = props;
  const [editing, setEditing] = useState(false);
  const [settled, setSettled] = useState(false);
  const setKey = [field, editing, awaitingCode, round?.phase, round?.projects[0]?.projectId].join("|");
  useEffect(() => {
    setSettled(false);
    const timer = setTimeout(() => setSettled(true), QUEST_CHOICE_ARM_MS);
    return () => clearTimeout(timer);
  }, [setKey]);
  const busy = props.busy || !settled;
  if (!isChoiceFieldKey(field)) return null;
  const record = isRecordConfirmKey(field) ? ctx?.record?.[field] : undefined;
  const choose = (value: ChoiceValue, roleLabel?: string) => onChoose(field, value, roleLabel);
  const skip = onSkip ? (
    <Choice muted disabled={busy} onClick={onSkip}>
      Skip
    </Choice>
  ) : null;
  const attach =
    onAttach && (field === "work" || field === "pastWork") ? (
      <Choice muted disabled={busy} onClick={onAttach}>
        attach a resume
      </Choice>
    ) : null;
  const confirmFirst = record !== undefined && !editing && field !== "askMeAbout" && field !== "dietaryRestrictions" && field !== "birthday";
  const pickerPresetOnly =
    record !== undefined && (field === "askMeAbout" || field === "dietaryRestrictions" || field === "birthday");

  let body: ReactNode;
  if (confirmFirst && !(field === "currentLocation" && !ctx?.placeOnRecord)) {
    body = (
      <RecordConfirm
        value={record}
        busy={busy}
        onYes={() => choose({ confirm: true })}
        onNo={() => {
          if (field === "classYear" || field === "currentLocation" || field === "hometown") setEditing(true);
          else onTypeInstead("that's not right", NOT_RIGHT_REPLY);
        }}
      />
    );
  } else {
    switch (field) {
      case "name":
        body = (
          <div className="ag-choices-list">
            <Choice primary disabled={busy} onClick={() => choose({ confirmed: true })}>
              yep
            </Choice>
            <Choice disabled={busy} onClick={() => onTypeInstead("that's not right", NOT_RIGHT_REPLY)}>
              that's not right
            </Choice>
          </div>
        );
        break;
      case "email":
        body = awaitingCode ? (
          <>
            <CodeForm address={awaitingCode} busy={busy} onConfirm={(code) => onConfirmCode(awaitingCode, code)} />
            <div className="ag-choices-list">
              {onResendCode ? (
                <Choice muted disabled={busy} onClick={() => onResendCode(awaitingCode)}>
                  send a new code
                </Choice>
              ) : null}
              <Choice muted disabled={busy} onClick={() => onTypeInstead("use a different email", "sure!  what's the address?")}>
                use a different email
              </Choice>
            </div>
          </>
        ) : (
          <div className="ag-choices-column">
            {(ctx?.emailOptions ?? []).map((o) => (
              <Choice key={o.address} primary={o.current} disabled={busy} onClick={() => choose({ address: o.address })}>
                {o.address}
              </Choice>
            ))}
            <Choice muted disabled={busy} onClick={() => onTypeInstead("use a different email", "sure!  what's the address?")}>
              use a different email
            </Choice>
          </div>
        );
        break;
      case "classYear":
        body = (
          <div className="ag-choices-scroll">
            <div className="ag-choices-list">
              {classYearChoices().map((y) => (
                <Choice key={y} disabled={busy} onClick={() => choose({ year: y })}>
                  {String(y)}
                </Choice>
              ))}
            </div>
          </div>
        );
        break;
      case "currentLocation":
        body = (
          <PlacePicker
            busy={busy}
            initial={ctx?.record?.currentLocation}
            onPick={(geonameId, label) => choose({ geonameId, label })}
          />
        );
        break;
      case "hometown":
        body = (
          <PlacePicker busy={busy} initial={record} label="Search for your hometown" onPick={(_id, label) => choose({ label })} />
        );
        break;
      case "history":
        body =
          round?.phase === "overall" ? (
            <OverallRolesPicker
              round={round}
              busy={busy}
              onDone={(domainIds, labels) =>
                choose({ action: "roles-overall", domainIds }, labels.join(", ") || ROLE_SKIP_LABEL)
              }
            />
          ) : round?.phase === "project" ? (
            <ProjectRolePicker
              round={round}
              busy={busy}
              onPick={(p, o) => choose({ action: "role", projectId: p.projectId, domainId: o.id }, o.label)}
              onSkip={(p) => choose({ action: "role-skip", projectId: p.projectId })}
            />
          ) : (
            <div className="ag-choices-list">
              <Choice primary disabled={busy} onClick={() => choose({ action: "looks-right" })}>
                looks right
              </Choice>
              <Choice
                disabled={busy}
                onClick={() => onTypeInstead("something's off", "oh no!  tell me what's off and I'll flag it for the team")}
              >
                something's off
              </Choice>
            </div>
          );
        break;
      case "askMeAbout":
        body = (
          <TopicPicker
            busy={busy}
            initial={pickerPresetOnly && record ? record.split(", ") : []}
            onDone={(items) => choose({ items })}
          />
        );
        break;
      case "birthday":
        body = (
          <BirthdayPicker
            busy={busy}
            initial={record ?? ""}
            onDone={choose}
            onInvalid={(text) => onNote?.(text, BIRTHDAY_RETRY_REPLY)}
          />
        );
        break;
      case "dietaryRestrictions":
        body = (
          <DietaryPicker
            busy={busy}
            initial={record ?? ""}
            onDone={(items) => choose({ items })}
          />
        );
        break;
      case "openTo":
        body = <OpenToPicker busy={busy} initial={ctx?.openTo} onDone={choose} />;
        break;
      default:
        body = null;
    }
  }
  const withSkip =
    !round && !awaitingCode && field !== "classYear" && field !== "name" && field !== "email" && skip;
  return (
    <div className="ag-choices" role="group" aria-label="Quick replies">
      {body}
      {withSkip || attach ? (
        <div className="ag-choices-pinned">
          {attach}
          {withSkip}
        </div>
      ) : null}
    </div>
  );
}
