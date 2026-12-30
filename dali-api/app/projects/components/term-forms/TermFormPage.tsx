import type { BindableForm } from "~/forms/lib/form-picker";
import { termSeason, formatDateShort, termCodeLabel } from "~/lib/display";
import { useTabHref } from "~/hooks/useTabHref";
import { PageTitle } from "~/components/PageTitle";
import type { ComponentProps } from "react";
import { useEffect, useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import { CircleCheck, CircleDashed, ClipboardList, Files, Lock, Plus, RotateCcw, Settings } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { Menu } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { StaffingBoardPage } from "~/projects/components/StaffingBoardPage";
import { AddResponseDialog } from "~/projects/components/AddResponseDialog";
import { useLevelUpTable } from "~/projects/components/LevelUpActions";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { postTermFormAction } from "~/projects/lib/term-forms-client";
import { lockPillLabel, pageSubtitle, rowChip, toast as copy, TERM_SLOT_CONFIG, type TermFormSlot } from "~/projects/lib/term-forms-copy";
import type { TermFormRow } from "~/projects/lib/term-forms.server";
import type { SlotBoardLoad } from "~/projects/lib/slot-board-page.server";
import type { ReuseSource, MissingPerson, BidIntentView } from "~/projects/lib/term-forms-ui.server";
import { defaultIntentFilter, type IntentFilter } from "~/projects/lib/bid-intent";
import { MissingList } from "./MissingList";
import { emptyIntentGroup, filterByIntent, IntentGroupBar, OddBidders, OtherBidFormsDialog } from "./BidIntent";
import { OpenDialog, RemindDialog } from "./TermFormDialogs";
import { TermFormTermPicker, type PickerData } from "./TermFormTermPicker";
import { TermFormSettingsView } from "./TermFormSettingsView";

export type TermFormPageData = {
  slot: TermFormSlot;
  row: TermFormRow;
  picker: PickerData;
  canManage: boolean;
  board: SlotBoardLoad | null;
  formMeta: { lastRemindedAt: string | null } | null;
  missing: MissingPerson[];
  /** Project bids only: intent and other bid forms for the term. */
  bids?: (BidIntentView & { formOptions: BindableForm[] }) | null;
  reuse: ReuseSource | null;
  forms: BindableForm[];
};

type DialogName = "open" | "reopen" | "remind" | "other-bid-forms" | null;
type View = "responded" | "missing" | "settings";

export function TermFormPage({ data }: { data: TermFormPageData }) {
  const { slot, row, picker, canManage, board, missing, reuse, forms } = data;
  const bids = data.bids ?? null;
  const [intentGroup, setIntentGroup] = useState<IntentFilter>(defaultIntentFilter(!!bids?.hasIntent));
  const shownMissing = bids?.hasIntent ? filterByIntent(missing, intentGroup) : missing;
  const config = TERM_SLOT_CONFIG[slot];
  const [params, setParams] = useSearchParams();
  const revalidator = useRevalidator();
  const { confirm } = useDialog();
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogName>(null);
  const [adding, setAdding] = useState(false);
  const [formId, setFormId] = useState<string | undefined>(undefined);
  const { tabHref, openTab } = useTabHref("view");
  const [view] = useSearchParamChoice<View>(
    "view",
    ["responded", ...(config.hasMissing ? (["missing"] as const) : []), ...(canManage ? (["settings"] as const) : [])],
    "responded",
  );

  const term = row.term;
  const binding = row.binding;
  const chip = rowChip(row);
  const responded = row.counts?.responded ?? 0;
  const missingCount = row.counts?.missing ?? null;
  const canClose = canManage && !!binding && row.state === "open" && row.collecting;
  const canReopen = canManage && !!binding && row.state === "closed" && row.collecting;
  const canOpen = canManage && !!term && !binding && !row.tooLate;

  async function closeForm() {
    if (!term) return;
    const missingLine =
      missingCount && missingCount > 0
        ? `${missingCount} ${missingCount === 1 ? "member hasn't" : "members haven't"} responded. They can't fill it out once it's closed. `
        : "Members can't fill it out once it's closed. ";
    const ok = await confirm({
      title: `Close ${config.label}?`,
      description: `${missingLine}Core can still add a response or reopen it.`,
      confirmLabel: "Close",
      onConfirm: async () => {
        const res = await postTermFormAction({ intent: "close", slot, termId: term.id });
        if (!res.ok) return res.error;
      },
    });
    if (!ok) return;
    toast.success(copy.closed(config.label));
    revalidator.revalidate();
  }

  const requested = params.get("action");
  useEffect(() => {
    if (!requested || !canManage) return;
    if (requested === "open" && canOpen) setDialog("open");
    if (requested === "close" && canClose) void closeForm();
    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  const levelUp = useLevelUpTable(canManage, canManage);
  const gateAudience = board?.gate === "ok" ? (board.binding?.gateAudience ?? null) : null;
  const lockLabel = binding ? lockPillLabel(gateAudience) : null;
  const formName = binding?.formName ?? null;
  const done = () => {
    setDialog(null);
    revalidator.revalidate();
  };

  const chosenForm = forms.find((f) => f.id === formId);
  const openingForm = chosenForm?.name ?? reuse?.formName ?? null;
  const previous = picker.collected.find((c) => c.state === "open");
  const stops = canOpen && previous ? `Opening it for ${termSeason(term!.code)} stops ${termSeason(previous.term.code)}'s form collecting.` : null;
  const remindBlocked =
    row.state !== "open" ? "This form isn't open, so a reminder would link to nothing." : null;

  const controls: PageRowControl[] = [];
  if (canClose) controls.push({ key: "close", label: "Close", icon: Lock, onClick: () => void closeForm() });
  if (canReopen) controls.push({ key: "reopen", label: "Reopen", icon: RotateCcw, onClick: () => setDialog("reopen") });
  if (canManage) controls.push({ key: "add-response", label: "Add response", icon: Plus, primary: true, onClick: () => setAdding(true) });

  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>{config.label}</PageTitle>
      {binding && (
        <PageBarMenuItems
          items={[
            { group: "overflow", key: "form", label: "Open the form", icon: ClipboardList, to: `/forms/edit/${binding.formId}` },
            bids && canManage && { group: "overflow", key: "other-forms", label: "Other bid forms", icon: Files, onSelect: () => setDialog("other-bid-forms") },
            canManage && board && { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => openTab("settings") },
          ]}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <TermFormTermPicker slot={slot} selected={term} picker={picker} />
        <Pill dot={chip.tone}>{chip.label}</Pill>
        {lockLabel && (
          <Pill dot="waiting">
            {lockLabel}
          </Pill>
        )}
        {binding && (
          <span className="text-sm text-muted-foreground">{pageSubtitle(row, formName)}</span>
        )}
        {bids && bids.otherBidForms.length > 0 && (
          <span className="text-sm text-muted-foreground">
            Also counting {bids.otherBidForms.map((f) => f.name).join(", ")}
          </span>
        )}
      </div>

      {!term && (
        <p className="rounded-os-card bg-card px-5 py-8 text-sm text-muted-foreground border border-border">
          Next term isn't set up yet. Add it in Admin, then open {config.label.toLowerCase()} for it here.
        </p>
      )}

      {term && !binding && row.tooLate && (
        <section className="rounded-os-card bg-card px-6 py-5 border border-border">
          <h2 className="text-base font-semibold text-foreground">
            {config.label} never opened for {termCodeLabel(term.code)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">The term is over, or a newer term already has this form.</p>
        </section>
      )}

      {term && !binding && !row.tooLate && (
        <section className="rounded-os-card bg-card px-6 py-5 border border-border">
          <h2 className="text-base font-semibold text-foreground">
            {config.label} isn't open for {termCodeLabel(term.code)}
          </h2>
          <p className="mt-1 max-w-[560px] text-sm text-muted-foreground">
            Opening it adds it to Paperwork for active members.
            {reuse ? ` It reuses the ${termSeason(reuse.termCode)} form, so last term's questions and columns carry over.` : ""}
          </p>
          {openingForm && (
            <div className="mt-4 inline-flex items-center gap-3 rounded-os-item border border-border bg-popover px-3 py-2 text-sm">
              <span className="font-medium text-foreground">{openingForm}</span>
              {!chosenForm && reuse && (
                <span className="text-muted-foreground">
                  {reuse.questionCount} {reuse.questionCount === 1 ? "question" : "questions"} · edited {formatDateShort(reuse.editedAt)}
                </span>
              )}
              {canManage && forms.length > 0 && (
                <Menu ariaLabel="Change form" trigger={<button type="button" className="font-semibold text-os-accent-ink hover:underline">Change form</button>}>
                  {forms.map((f) => (
                    <Menu.Item key={f.id} checked={f.id === (formId ?? undefined)} onSelect={() => setFormId(f.id)}>
                      {f.name}
                    </Menu.Item>
                  ))}
                </Menu>
              )}
            </div>
          )}
          {!openingForm && canManage && forms.length > 0 && (
            <div className="mt-4">
              <Menu ariaLabel="Pick a form" trigger={<button type="button" className="text-sm font-semibold text-os-accent-ink hover:underline">Pick a form</button>}>
                {forms.map((f) => (
                  <Menu.Item key={f.id} onSelect={() => setFormId(f.id)}>
                    {f.name}
                  </Menu.Item>
                ))}
              </Menu>
            </div>
          )}
          {canOpen && (
            <div className="mt-5">
              <Button onClick={() => setDialog("open")}>Open for {termSeason(term.code)}</Button>
            </div>
          )}
        </section>
      )}

      {term && binding && board && (
        <>
          {(config.hasMissing || canManage) && (
            <PageTabRow
              label={config.label}
              tabs={[
                { label: "Responded", icon: CircleCheck, count: responded, active: view === "responded", href: tabHref(null) },
                ...(config.hasMissing && missingCount !== null
                  ? [{ label: "Missing", icon: CircleDashed, count: missingCount, active: view === "missing", href: tabHref("missing") }]
                  : []),
              ]}
              controls={controls}
              settings={canManage && { active: view === "settings", href: tabHref("settings") }}
            />
          )}
          {view === "settings" ? (
            <TermFormSettingsView
              key={`${term.id}:${binding.closesAt}`}
              slot={slot}
              slotLabel={config.label}
              term={term}
              binding={binding}
              state={row.state}
              forms={forms}
              responded={responded}
              missing={missingCount}
              gateAudience={gateAudience}
              onUndone={async () => {
                await revalidator.revalidate();
                openTab(null);
              }}
              onChanged={() => revalidator.revalidate()}
            />
          ) : view === "missing" ? (
            <>
              {bids?.hasIntent && <IntentGroupBar people={missing} value={intentGroup} onChange={setIntentGroup} />}
              <MissingList
                people={shownMissing}
                canManage={canManage}
                remindDisabledReason={remindBlocked}
                onRemind={() => setDialog("remind")}
                onAddResponse={() => setAdding(true)}
                emptyLabel={bids?.hasIntent ? emptyIntentGroup(intentGroup) : undefined}
                showIntent={!!bids?.hasIntent && intentGroup === "all"}
              />
              {bids && <OddBidders people={bids.oddBidders} />}
            </>
          ) : (
            <StaffingBoardPage
              data={board}
              slot={slot}
              label={config.label}
              emptyLabel={config.emptyLabel}
              tableProps={
                slot === "level-up"
                  ? (levelUp.tableProps as unknown as ComponentProps<typeof StaffingBoardPage>["tableProps"])
                  : undefined
              }
              termForm={{ adding, onAddClose: () => setAdding(false) }}
            />
          )}
        </>
      )}
      {view !== "responded" && adding && board?.gate === "ok" && board.cycle.id && (
        <AddResponseDialog cycleId={board.cycle.id} slot={slot} slotLabel={config.label} onClose={() => setAdding(false)} />
      )}

      {dialog && term && (dialog === "open" || dialog === "reopen") && (
        <OpenDialog
          mode={dialog}
          slot={slot}
          termId={term.id}
          slotLabel={config.label}
          title={dialog === "open" ? `Open ${config.label} for ${termSeason(term.code)}` : `Reopen ${config.label}`}
          subtitle={
            dialog === "open"
              ? [openingForm, "goes to active members"].filter(Boolean).join(" · ")
              : [formName, missingCount ? `${missingCount} ${missingCount === 1 ? "member" : "members"} missing` : null].filter(Boolean).join(" · ")
          }
          formId={dialog === "open" ? formId : undefined}
          initialClosesAt={dialog === "reopen" ? (binding?.closesAt ?? null) : null}
          canRemind={config.hasMissing}
          note={stops}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === "remind" && term && binding && (
        <RemindDialog
          slot={slot}
          termId={term.id}
          formName={binding.formName}
          closesAt={binding.closesAt}
          published={binding.published}
          lastRemindedAt={data.formMeta?.lastRemindedAt ?? null}
          names={shownMissing.map((m) => m.name)}
          intentGroup={bids?.hasIntent ? intentGroup : undefined}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === "other-bid-forms" && term && bids && binding && (
        <OtherBidFormsDialog
          termId={term.id}
          current={binding.otherBidFormIds}
          options={bids.formOptions}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </div>
  );
}
