import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { isSlot, listSelectableForms, type Slot } from "./form-slots";
import { loadSlotBoard } from "./slot-board-page.server";
import { enrichLevelUpRows } from "./level-up-board.server";
import { loadTermFormPage, loadTermFormsForTerm, isRosterSlot } from "./term-forms.server";
import { loadTermFormsNeedsCore } from "./term-forms-needs-core.server";
import {
  loadBidIntentView,
  loadMissingPeople,
  loadReuseSource,
  requireTermFormsAccess,
} from "./term-forms-ui.server";
import { TERM_FORM_SLOT_ORDER } from "./term-forms-copy";

export function slotFromParams(slot: string | undefined): Slot {
  if (!slot || !isSlot(slot)) throw new Response("Not found", { status: 404 });
  return slot;
}

export async function loadTermFormsOverviewPage(request: Request) {
  const access = await requireTermFormsAccess(request);
  if (access instanceof Response) return access;
  const [{ rows, terms, termId }, needsCore, current] = await Promise.all([
    loadTermFormsForTerm(new URL(request.url).searchParams.get("term")),
    loadTermFormsNeedsCore(),
    currentTerm(request),
  ]);
  const ordered = TERM_FORM_SLOT_ORDER.map((slot) => rows.find((r) => r.slot === slot)!);
  const reuse = Object.fromEntries(
    await Promise.all(
      ordered.filter((r) => !r.binding).map(async (r) => [r.slot, (await loadReuseSource(r.slot))?.termCode ?? null] as const),
    ),
  );
  return {
    rows: ordered,
    terms: terms.map((t) => ({ ...t, isCurrent: t.id === current?.id })),
    termId,
    needsCore,
    reuse,
    canManage: access.canManage,
  };
}

export async function loadTermFormBoardPage(request: Request, slotParam: string | undefined) {
  const slot = slotFromParams(slotParam);
  const access = await requireTermFormsAccess(request);
  if (access instanceof Response) return access;

  const url = new URL(request.url);
  if (url.searchParams.get("settings") === "1") {
    url.searchParams.delete("settings");
    url.searchParams.set("view", "settings");
    return redirect(`${url.pathname}?${url.searchParams}`);
  }
  const termParam = url.searchParams.get("term");
  const page = await loadTermFormPage(slot, termParam);
  if (!page) {
    url.searchParams.delete("term");
    return redirect(`${url.pathname}${url.search}`);
  }
  const { row, picker } = page;
  if (!termParam && row.term) {
    url.searchParams.set("term", row.term.id);
    return redirect(`${url.pathname}?${url.searchParams}`);
  }

  const base = { slot, row, picker, canManage: access.canManage };
  if (!row.binding) {
    const [reuse, forms] = await Promise.all([
      loadReuseSource(slot),
      access.canManage ? listSelectableForms() : Promise.resolve([]),
    ]);
    return { ...base, board: null, formMeta: null, missing: [], bids: null, reuse, forms };
  }

  const [board, form] = await Promise.all([
    loadSlotBoard(
      request,
      slot,
      slot === "level-up"
        ? { enrichRows: (rows, { cycleIds, binding }) => enrichLevelUpRows(rows, { cycleIds, binding }) }
        : { withTermColumns: slot === "intent-to-work" },
    ),
    prisma.form.findUnique({
      where: { id: row.binding.formId },
      select: { lastRemindedAt: true },
    }),
  ]);
  if (board instanceof Response) return board;

  const bindingRec = row.binding;
  const bidIntent =
    slot === "project-bids" && row.term
      ? await loadBidIntentView({
          cycleId: bindingRec.cycleId,
          termId: row.term.id,
          otherBidFormIds: bindingRec.otherBidFormIds,
        })
      : null;
  const [missing, forms] = await Promise.all([
    isRosterSlot(slot) && row.counts?.missingUserIds.length
      ? loadMissingPeople(row.counts.missingUserIds, bidIntent?.intents)
      : Promise.resolve([]),
    access.canManage ? listSelectableForms() : Promise.resolve([]),
  ]);
  return {
    ...base,
    board,
    formMeta: { lastRemindedAt: form?.lastRemindedAt?.toISOString() ?? null },
    missing,
    bids: bidIntent ? { ...bidIntent.view, formOptions: forms.filter((f) => f.id !== bindingRec.formId) } : null,
    reuse: null,
    forms,
  };
}
