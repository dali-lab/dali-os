import { emit, type EventActor, type EventTx } from "~/lib/events/emit.server";

type Binding = { id: string; slot: string; cycleId: string };

export async function emitTermFormPublished(
  tx: EventTx,
  args: { binding: Binding; actor: EventActor; via: string; request?: Request },
): Promise<void> {
  await emit(tx, {
    type: "core.term_form.published",
    entityId: args.binding.id,
    actor: args.actor,
    data: { slot: args.binding.slot, cycleId: args.binding.cycleId },
    auditMetadata: { via: args.via },
    request: args.request,
  });
}

export async function emitTermFormClosed(
  tx: EventTx,
  args: { binding: Binding; actor: EventActor; request?: Request },
): Promise<void> {
  await emit(tx, {
    type: "core.term_form.closed",
    entityId: args.binding.id,
    actor: args.actor,
    data: { slot: args.binding.slot, cycleId: args.binding.cycleId },
    request: args.request,
  });
}

export async function emitTermFormBindingChanged(
  tx: EventTx,
  args: {
    binding: Binding;
    change: "bound" | "cleared" | "mapping" | "gate";
    actor: EventActor;
    request?: Request;
  },
): Promise<void> {
  await emit(tx, {
    type: "core.term_form.binding.changed",
    entityId: args.binding.id,
    actor: args.actor,
    data: { slot: args.binding.slot, cycleId: args.binding.cycleId, change: args.change },
    request: args.request,
  });
}
