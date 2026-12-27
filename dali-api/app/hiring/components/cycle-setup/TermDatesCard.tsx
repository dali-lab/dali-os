import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import { InfoTip, MultiSelect, Select } from "~/components/ui/floating";
import { DateField } from "~/components/ui/DateField";
import { useOsChrome } from "~/components/os-chrome";
import { termChoices, type TermOption } from "~/lib/terms.shared";
import {
  eligibleStartTerms,
  pruneStartTermIds,
  type StartTermOption,
} from "~/hiring/lib/start-terms";
import { APPLICATION_TZ, getZonedYMD } from "~/lib/timezone";
import { useSaveError } from "~/hooks/useSaveError";
import { cn } from "~/lib/cn";
import { useSaveReply, useSetupPart } from "./SetupSaveBar";

function toYmd(iso: Date | string | null): string {
  if (!iso) return "";
  const { year, month, day } = getZonedYMD(new Date(iso), APPLICATION_TZ);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const idSet = (ids: string[]) => [...ids].sort().join();

// The term dates every phase (Week N starts N-1 weeks after term start); the
// application window (open and close dates) sits beside it. Extending the
// close keeps its own card, since it only matters once a close date is set.
export function TermDatesCard({
  termId,
  termOptions,
  openDate,
  closeDate,
  cycleStatus,
  startTermIds,
  startTermCandidates,
  showStartTerms = false,
  offerRespondBy = null,
  waitlistRespondBy = null,
  showRespondBy = false,
}: {
  termId: string | null;
  termOptions: TermOption[];
  openDate: Date | string | null;
  /** The intended close (the pre-extension date when an extension is active). */
  closeDate: Date | string | null;
  cycleStatus: string;
  /** The start terms this cycle offers applicants. */
  startTermIds: string[];
  /** Every term, with sortKey, so the eligible set is computed here. */
  startTermCandidates: StartTermOption[];
  /** Students cycles only: Fellowship/Core hires are already members. */
  showStartTerms?: boolean;
  offerRespondBy?: Date | string | null;
  waitlistRespondBy?: Date | string | null;
  /** Cycles whose decisions go out by email. */
  showRespondBy?: boolean;
}) {
  const { panel, panelPad, sectionTitle, fieldLabel } = useOsChrome();
  const fetcher = useFetcher<{ error?: string }>();
  const saving = fetcher.state !== "idle";
  const reply = useSaveReply(fetcher);
  const [saveError, clearError] = useSaveError(reply?.error ?? null, saving);
  const [term, setTerm] = useState(termId ?? "");
  const [open, setOpen] = useState(toYmd(openDate));
  const [close, setClose] = useState(toYmd(closeDate));
  const [startTerms, setStartTerms] = useState<string[]>(startTermIds);
  const [offerBy, setOfferBy] = useState(toYmd(offerRespondBy));
  const [waitlistBy, setWaitlistBy] = useState(toYmd(waitlistRespondBy));
  const saved = {
    term: termId ?? "",
    open: toYmd(openDate),
    close: toYmd(closeDate),
    offerBy: toYmd(offerRespondBy),
    waitlistBy: toYmd(waitlistRespondBy),
    startTerms: startTermIds,
  };
  const [seen, setSeen] = useState(saved);
  if (JSON.stringify(seen) !== JSON.stringify(saved)) {
    const take = (was: string, now: string) => (value: string) => (value === was ? now : value);
    setSeen(saved);
    setTerm(take(seen.term, saved.term));
    setOpen(take(seen.open, saved.open));
    setClose(take(seen.close, saved.close));
    setOfferBy(take(seen.offerBy, saved.offerBy));
    setWaitlistBy(take(seen.waitlistBy, saved.waitlistBy));
    setStartTerms((value) => (idSet(value) === idSet(seen.startTerms) ? saved.startTerms : value));
  }
  // The open date is fixed once applications have opened.
  const openLocked = cycleStatus !== "Draft";

  // Eligibility follows the term picked ABOVE, not the saved one, so moving the
  // cycle's term immediately narrows what can be offered. The server re-floors
  // on save regardless (setCycleStartTerms) — this is so the lead sees it.
  const floorSortKey =
    startTermCandidates.find((t) => t.id === term)?.sortKey ?? null;
  const eligible = eligibleStartTerms(startTermCandidates, floorSortKey);
  // Picks the term change just invalidated drop out of the control rather than
  // sitting there looking saved and disappearing on Save.
  const chosenStartTerms = pruneStartTermIds(
    startTerms,
    startTermCandidates,
    floorSortKey,
  );

  const dirty =
    term !== saved.term ||
    open !== saved.open ||
    close !== saved.close ||
    offerBy !== saved.offerBy ||
    waitlistBy !== saved.waitlistBy ||
    idSet(chosenStartTerms) !== idSet(pruneStartTermIds(startTermIds, startTermCandidates, floorSortKey));
  const discard = () => {
    clearError();
    setTerm(saved.term);
    setOpen(saved.open);
    setClose(saved.close);
    setStartTerms(startTermIds);
    setOfferBy(saved.offerBy);
    setWaitlistBy(saved.waitlistBy);
  };
  const formRef = useRef<HTMLFormElement>(null);
  useSetupPart("term-dates", {
    label: "Term and dates",
    dirty,
    saving,
    invalid: null,
    error: saveError,
    save: () => void fetcher.submit(formRef.current),
    discard,
  });

  return (
    <fetcher.Form ref={formRef} method="post" className={cn(panel, panelPad, "flex flex-col gap-4")}>
      <input type="hidden" name="intent" value="save-term-dates" />
      <div className="flex flex-col gap-1">
        <h3 className={sectionTitle}>Term and dates</h3>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className={cn(fieldLabel, "w-56")}>
          Term
          <Select
            name="termId"
            ariaLabel="Term"
            value={term}
            placeholder="Pick a term"
            onChange={setTerm}
            options={termChoices(termOptions, { includeAll: false })}
            buttonClassName="w-full"
          />
        </div>
        <div className={fieldLabel}>
          Applications open
          <DateField
            mode="date"
            name="openDate"
            value={open}
            onChange={setOpen}
            disabled={openLocked}
            ariaLabel="Applications open"
            className="w-44"
            buttonClassName="w-full"
          />
        </div>
        <div className={fieldLabel}>
          Applications close
          <DateField
            mode="date"
            name="closeDate"
            value={close}
            onChange={setClose}
            ariaLabel="Applications close"
            className="w-44"
            buttonClassName="w-full"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Applications stop at 11:59 PM Eastern on the close date.</p>

      {showStartTerms && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <input
            type="hidden"
            name="startTermIds"
            value={JSON.stringify(chosenStartTerms)}
          />
          <div className={cn(fieldLabel, "w-72")}>
            <span className="flex items-center gap-1.5">
              Start terms
              <InfoTip content="The terms an applicant can choose to begin in. A start term can't be earlier than the term above, since that's when the hiring runs." />
            </span>
            <MultiSelect
              values={chosenStartTerms}
              options={eligible.map((t) => ({ value: t.id, label: t.code }))}
              onChange={setStartTerms}
              ariaLabel="Start terms this cycle offers"
              placeholder="Same term as the cycle"
              emptyLabel={term ? "No terms on or after this one" : "Pick a term first"}
              buttonClassName="w-full"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {chosenStartTerms.length === 0
              ? "Applicants aren't asked. Hires start in the cycle's own term."
              : chosenStartTerms.length === 1
                ? "One term, so applicants aren't asked. Everyone hired starts in it."
                : "Applicants pick one of these on the application. Core can change it later from Onboarding."}
          </p>
        </div>
      )}

      {showRespondBy && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className={fieldLabel}>
              Offer response deadline
              <DateField
                mode="date"
                name="offerRespondBy"
                value={offerBy}
                onChange={setOfferBy}
                ariaLabel="Offer response deadline"
                className="w-44"
                buttonClassName="w-full"
              />
            </div>
            <div className={fieldLabel}>
              Waitlist response deadline
              <DateField
                mode="date"
                name="waitlistRespondBy"
                value={waitlistBy}
                onChange={setWaitlistBy}
                ariaLabel="Waitlist response deadline"
                className="w-44"
                buttonClassName="w-full"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            The Accepted and Waitlisted emails show these where they use {"{{respondBy}}"}. A
            decision that uses it can't be released until its date is set and still ahead.
          </p>
        </div>
      )}
    </fetcher.Form>
  );
}
