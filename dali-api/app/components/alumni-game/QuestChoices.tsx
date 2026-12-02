import { useState, type ReactNode } from "react";
import {
  DIETARY_CHOICES,
  MONTH_NAMES,
  ROLE_SKIP_LABEL,
  classYearChoices,
  isChoiceFieldKey,
  type ChoiceFieldKey,
  type QuestFieldKey,
  type QuestionContext,
} from "~/alumni/lib/quest";
import { ASK_ME_ABOUT_SUGGESTIONS } from "~/alumni/lib/alumni-onboarding";
import { OPEN_TO_CHOICES } from "~/members/lib/open-to";
import { MAX_ASK_ME_ABOUT, MAX_ASK_ME_ABOUT_LENGTH } from "~/members/lib/profile-limits";
import { usePlaceSearch } from "~/members/lib/use-place-search";
import type { LegacyProject, RoleOption } from "~/alumni/lib/legacy-roles.server";

export type RoleRound = { projects: LegacyProject[]; options: RoleOption[]; total: number; skipped: string[] };

export type ChoiceValue = Record<string, unknown>;

export type QuestChoicesProps = {
  field: QuestFieldKey;
  ctx?: QuestionContext;
  busy: boolean;
  awaitingCode: string | null;
  round: RoleRound | null;
  onChoose: (field: ChoiceFieldKey, value: ChoiceValue, roleLabel?: string) => void;
  onConfirmCode: (address: string, code: string) => void;
  onTypeInstead: (you: string, tim: string) => void;
  onSkip?: () => void;
};

export function hasChoiceUi(field: QuestFieldKey): field is ChoiceFieldKey {
  return isChoiceFieldKey(field);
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
      <input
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

function PlacePicker({ busy, onPick }: { busy: boolean; onPick: (id: number, label: string) => void }) {
  const { places, query, search } = usePlaceSearch();
  return (
    <>
      <div className="ag-phone-input">
        <input
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Search for a city"
          aria-label="Search for a city"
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

function TopicPicker({ busy, onDone }: { busy: boolean; onDone: (items: string[]) => void }) {
  const [options, setOptions] = useState<string[]>([...ASK_ME_ABOUT_SUGGESTIONS]);
  const [selected, setSelected] = useState<string[]>([]);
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
      <div className="ag-choices-list">
        {options.map((t) => (
          <Choice key={t} pressed={selected.includes(t)} onClick={() => toggle(t)}>
            {t}
          </Choice>
        ))}
        <Choice muted onClick={() => setAdding((v) => !v)}>
          + add your own
        </Choice>
      </div>
      {adding ? (
        <form
          className="ag-phone-input"
          onSubmit={(e) => {
            e.preventDefault();
            addOwn();
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_ASK_ME_ABOUT_LENGTH}
            placeholder="A topic"
            aria-label="A topic"
            autoFocus
          />
          <button type="submit" disabled={draft.trim() === ""}>
            Add
          </button>
        </form>
      ) : null}
      <div className="ag-choices-list">
        <Choice primary disabled={busy || selected.length === 0} onClick={() => onDone(selected)}>
          {`done (${selected.length})`}
        </Choice>
      </div>
    </>
  );
}

function BirthdayPicker({ busy, onDone }: { busy: boolean; onDone: (v: ChoiceValue) => void }) {
  const [month, setMonth] = useState<number | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const [year, setYear] = useState("");
  if (month === null) {
    return (
      <>
        <p className="ag-choices-label">Month</p>
        <div className="ag-choices-list">
          {MONTH_NAMES.map((m, i) => (
            <Choice key={m} onClick={() => setMonth(i + 1)}>
              {m}
            </Choice>
          ))}
        </div>
      </>
    );
  }
  if (day === null) {
    const days = new Date(Date.UTC(2000, month, 0)).getUTCDate();
    return (
      <>
        <p className="ag-choices-label">{`Day in ${MONTH_NAMES[month - 1]}`}</p>
        <div className="ag-choices-list">
          {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
            <Choice key={d} onClick={() => setDay(d)}>
              {String(d)}
            </Choice>
          ))}
        </div>
      </>
    );
  }
  const send = (withYear: boolean) =>
    onDone({ month, day, ...(withYear && year.trim() !== "" ? { year: Number(year) } : {}) });
  return (
    <form
      className="ag-phone-input"
      onSubmit={(e) => {
        e.preventDefault();
        send(true);
      }}
    >
      <input
        value={year}
        onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
        inputMode="numeric"
        placeholder="Year (optional)"
        aria-label="Birth year, optional"
        autoFocus
      />
      <button type="submit" disabled={busy || (year !== "" && year.length !== 4)}>
        Send
      </button>
      <button type="button" disabled={busy} onClick={() => send(false)}>
        No year
      </button>
    </form>
  );
}

function OpenToPicker({ busy, onDone }: { busy: boolean; onDone: (v: ChoiceValue) => void }) {
  const [on, setOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(OPEN_TO_CHOICES.map((c) => [c.key, false])),
  );
  return (
    <>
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
      <div className="ag-choices-list">
        <Choice primary disabled={busy} onClick={() => onDone({ ...on })}>
          done
        </Choice>
      </div>
    </>
  );
}

function RolePicker({
  round,
  busy,
  onPick,
  onSkip,
}: {
  round: RoleRound;
  busy: boolean;
  onPick: (project: LegacyProject, option: RoleOption) => void;
  onSkip: (project: LegacyProject) => void;
}) {
  const project = round.projects[0];
  return (
    <>
      <p className="ag-choices-label">{`${round.total - round.projects.length + 1} of ${round.total}`}</p>
      <div className="ag-choices-list">
        {round.options.map((o) => (
          <Choice key={o.id} disabled={busy} onClick={() => onPick(project, o)}>
            {o.label}
          </Choice>
        ))}
        <Choice muted disabled={busy} onClick={() => onSkip(project)}>
          {ROLE_SKIP_LABEL}
        </Choice>
      </div>
    </>
  );
}

export function QuestChoices(props: QuestChoicesProps) {
  const { field, ctx, busy, awaitingCode, round, onChoose, onConfirmCode, onTypeInstead, onSkip } = props;
  if (!hasChoiceUi(field)) return null;
  const choose = (value: ChoiceValue, roleLabel?: string) => onChoose(field, value, roleLabel);
  const skip = onSkip ? (
    <Choice muted disabled={busy} onClick={onSkip}>
      Skip
    </Choice>
  ) : null;

  let body: ReactNode;
  switch (field) {
    case "name":
      body = (
        <div className="ag-choices-list">
          <Choice primary disabled={busy} onClick={() => choose({ confirmed: true })}>
            yep
          </Choice>
          <Choice disabled={busy} onClick={() => onTypeInstead("that's not right", "no problem!  what should it say?")}>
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
        <div className="ag-choices-list">
          {classYearChoices().map((y) => (
            <Choice key={y} disabled={busy} onClick={() => choose({ year: y })}>
              {String(y)}
            </Choice>
          ))}
          {skip}
        </div>
      );
      break;
    case "currentLocation":
      body = <PlacePicker busy={busy} onPick={(geonameId, label) => choose({ geonameId, label })} />;
      break;
    case "history":
      body = round ? (
        <RolePicker
          round={round}
          busy={busy}
          onPick={(p, o) =>
            choose({ action: "role", projectId: p.projectId, domainId: o.id, skipped: round.skipped }, o.label)
          }
          onSkip={(p) => choose({ action: "role-skip", projectId: p.projectId, skipped: round.skipped })}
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
      body = <TopicPicker busy={busy} onDone={(items) => choose({ items })} />;
      break;
    case "birthday":
      body = <BirthdayPicker busy={busy} onDone={choose} />;
      break;
    case "dietaryRestrictions":
      body = (
        <div className="ag-choices-list">
          {DIETARY_CHOICES.map((o) => (
            <Choice key={o} disabled={busy} onClick={() => choose({ option: o })}>
              {o}
            </Choice>
          ))}
          <Choice muted disabled={busy} onClick={() => onTypeInstead("something else", "got it!  what should I note down?")}>
            something else
          </Choice>
        </div>
      );
      break;
    case "openTo":
      body = <OpenToPicker busy={busy} onDone={choose} />;
      break;
  }
  const withSkip = !round && !awaitingCode && field !== "classYear" && field !== "name" && field !== "email" && skip;
  return (
    <div className="ag-choices" role="group" aria-label="Quick replies">
      {body}
      {withSkip ? <div className="ag-choices-list">{skip}</div> : null}
    </div>
  );
}
