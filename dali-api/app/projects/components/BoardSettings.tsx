import { ClipboardList, Lock, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";
import { ExternalLink, MoreHorizontal, Send } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { GATE_OPTIONS } from "./SlotGateControl";

type SelectableForm = { id: string; name: string; published: boolean };

type Binding = {
  formId: string;
  formName: string;
  published: boolean;
  gateAudience: string | null;
} | null;

function useBoardAction() {
  const fetcher = useFetcher<{ ok?: boolean; error?: string; needsMove?: boolean; movedFrom?: string | null }>();
  const toast = useToast();
  const data = fetcher.state === "idle" ? fetcher.data : undefined;
  useEffect(() => {
    if (data?.error && !data.needsMove) toast.error(data.error);
    else if (data?.movedFrom) toast(`Moved off ${data.movedFrom}.`);
  }, [data, toast]);
  return {
    submit: (fields: Record<string, string>) => fetcher.submit(fields, { method: "post" }),
    pending: fetcher.formData,
    refusal: data?.needsMove ? data : undefined,
  };
}

// The line under a board's title: which form it collects with, whether it's
// open and whether it locks the app. Managers change all three from the ⋯
// menu beside it.
export function BoardSettings({
  slotLabel,
  binding,
  forms,
  canManage,
  pastTerm = false,
  inTermForm = false,
}: {
  slotLabel: string;
  binding: Binding;
  forms: SelectableForm[];
  canManage: boolean;
  pastTerm?: boolean;
  inTermForm?: boolean;
}) {
  const { confirm } = useDialog();
  const action = useBoardAction();
  const pendingPublished = action.pending?.get("published");
  const published = pendingPublished != null ? pendingPublished === "1" : !!binding?.published;
  const pendingGate = action.pending?.get("gateAudience");
  const gate = pendingGate != null ? String(pendingGate) : (binding?.gateAudience ?? "");

  const [tried, setTried] = useState<string | null>(null);
  const refusal = action.refusal;
  useEffect(() => {
    if (!refusal || !tried) return;
    void confirm({
      title: "Move this form here?",
      description: refusal.error ?? "",
      confirmLabel: "Move it here",
      tone: "destructive",
    }).then((ok) => {
      if (ok) action.submit({ intent: "set-slot-form", formId: tried, allowMove: "1" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusal]);

  async function removeForm() {
    const ok = await confirm({
      title: "Remove the form?",
      description: "Members won't see a form for this term until another is chosen. Submitted responses are kept.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) action.submit({ intent: "set-slot-form", formId: "" });
  }

  function pickForm(form: SelectableForm) {
    setTried(form.id);
    action.submit({ intent: "set-slot-form", formId: form.id });
  }

  const gateLabel = GATE_OPTIONS.find((o) => o.value === gate)?.label;
  const editable = canManage && !pastTerm;
  const showMenu = editable || (canManage && !!binding);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {binding && !inTermForm && (
        <>
          <span>
            Collecting with{" "}
            <Link to={`/forms/edit/${binding.formId}`} className="text-foreground hover:underline">
              {binding.formName}
            </Link>
          </span>
          <span aria-hidden>·</span>
          <span>{published ? "Open" : "Closed"}</span>
        </>
      )}
      {binding && gate && (
        <>
          {!inTermForm && <span aria-hidden>·</span>}
          <span>Locks the app for {gateLabel?.toLowerCase()}</span>
        </>
      )}
      {!binding && <span>No {slotLabel} form is connected for this term.</span>}
      {showMenu && (
        <Menu
          ariaLabel={`${slotLabel} settings`}
          trigger={<IconButton label={`${slotLabel} settings`} icon={MoreHorizontal} />}
        >
          {editable && (
            <Menu.Sub icon={<ClipboardList />} label={binding ? "Change form" : "Choose a form"}>
              {forms.map((f) => (
                <Menu.Item key={f.id} checked={f.id === binding?.formId} onSelect={() => pickForm(f)}>
                  {f.name + (f.published ? "" : " (unpublished)")}
                </Menu.Item>
              ))}
            </Menu.Sub>
          )}
          {binding && (
            <>
              {editable && (
                <>
                  <Menu.Item icon={<Unlink />} onSelect={() => void removeForm()}>Remove form</Menu.Item>
                  {!inTermForm && (
                    <Menu.Item
                      checked={published}
                      onSelect={() => action.submit({ intent: "set-slot-published", published: published ? "0" : "1" })}
                    >
                      Open for submissions
                    </Menu.Item>
                  )}
                  <Menu.Sub icon={<Lock />} label="Lock the app">
                    {GATE_OPTIONS.map((o) => (
                      <Menu.Item
                        key={o.value}
                        checked={o.value === gate}
                        onSelect={() => action.submit({ intent: "set-slot-gate", gateAudience: o.value })}
                      >
                        {o.label}
                      </Menu.Item>
                    ))}
                  </Menu.Sub>
                </>
              )}
              {editable && <Menu.Separator />}
              {published && !pastTerm && (
                <Menu.LinkItem
                  to={`/core/communications/announcements?formId=${encodeURIComponent(binding.formId)}&audience=all`}
                  icon={<Send className="size-icon-sm" />}
                >
                  Send to members
                </Menu.LinkItem>
              )}
              <Menu.LinkItem to={`/forms/edit/${binding.formId}`} icon={<ExternalLink className="size-icon-sm" />}>
                Open form
              </Menu.LinkItem>
            </>
          )}
        </Menu>
      )}
    </div>
  );
}
