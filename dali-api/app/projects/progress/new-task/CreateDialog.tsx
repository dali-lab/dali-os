import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { IconButton } from "~/components/ui/IconButton";
import { TextInput } from "~/components/ui/TextInput";
import { isComposing } from "~/components/ui/composing";
import { Toggle } from "~/components/ui/Toggle";
import { quoted } from "~/lib/confirm-copy";
import { submitAndAddShortcutLabel, submitShortcutLabel } from "~/lib/shortcuts";

export type CreateNoun = "task" | "story" | "epic";

const COPY: Record<CreateNoun, { title: string; more: string }> = {
  task: { title: "Task title", more: "Create more tasks" },
  story: { title: "Story name", more: "Create more stories" },
  epic: { title: "Epic name", more: "Create more epics" },
};

export const createMoreKey = (noun: CreateNoun) => `dali:new-${noun}:create-more`;

function readCreateMore(noun: CreateNoun): boolean {
  try {
    return window.localStorage.getItem(createMoreKey(noun)) === "1";
  } catch {
    return false;
  }
}

function writeCreateMore(noun: CreateNoun, on: boolean) {
  try {
    window.localStorage.setItem(createMoreKey(noun), on ? "1" : "0");
  } catch {
    // storage unavailable
  }
}

export function CreateDialog({
  noun,
  crumb,
  title,
  onTitleChange,
  description,
  chips,
  children,
  dirty,
  ready,
  onCreate,
  onCreateMore,
  addNext,
  onClose,
}: {
  noun: CreateNoun;
  crumb: string;
  title: string;
  onTitleChange: (title: string) => void;
  description: ReactNode;
  chips: ReactNode;
  children?: ReactNode;
  dirty: boolean;
  ready: boolean;
  onCreate: () => Promise<boolean>;
  onCreateMore: () => void;
  /** Creates this, then opens the dialog for what goes under it. */
  addNext?: { label: string; create: () => Promise<boolean> };
  onClose: () => void;
}) {
  const dialog = useDialog();
  const titleRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [createMore, setCreateMore] = useState(() => readCreateMore(noun));
  const copy = COPY[noun];

  const requestClose = useCallback(async () => {
    if (dirty && !(await dialog.confirm({ title: `Discard ${quoted(title, `this ${noun}`)}?`, confirmLabel: "Discard", tone: "destructive" }))) return;
    onClose();
  }, [dirty, dialog, title, noun, onClose]);

  async function submit(next?: typeof addNext) {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await (next ? next.create() : onCreate());
    if (ok && next) return;
    setBusy(false);
    if (!ok) return;
    if (createMore) {
      onCreateMore();
      titleRef.current?.focus();
    } else {
      onClose();
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit(e.shiftKey ? addNext : undefined);
    }
  }

  return (
    <Modal
      open
      onClose={() => void requestClose()}
      isDirty={false}
      labelledBy={`new-${noun}-crumb`}
      placement="top"
      initialFocusRef={titleRef}
      containerClassName="w-full max-w-[640px] my-8 overflow-hidden os-surface"
    >
      <div onKeyDown={onKeyDown} className="flex flex-col">
        <div className="flex items-center gap-2 px-5 pb-1 pt-4">
          <span id={`new-${noun}-crumb`} className="flex items-center gap-2">
            <span className="rounded-md bg-os-well px-2 py-0.5 text-sm font-semibold text-muted-foreground">{crumb}</span>
            <ChevronRight className="size-icon-sm text-os-muted" aria-hidden />
            <span className="text-sm text-muted-foreground">New {noun}</span>
          </span>
          <IconButton label="Close" icon={X} className="ml-auto" onClick={() => void requestClose()} />
        </div>
        <div className="flex items-baseline gap-1 px-5 pb-1 pt-2.5">
          <TextInput
            variant="bare"
            ref={titleRef}
            aria-label={copy.title}
            aria-required="true"
            placeholder={copy.title}
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isComposing(e) && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            className="flex-1 text-2xl font-bold leading-7 text-foreground"
          />
          {title.trim() === "" && (
            <span aria-hidden data-testid="title-required" className="text-2xl font-bold leading-7 text-[var(--os-danger-ink)]">
              *
            </span>
          )}
        </div>
        <div className="px-5 pb-[18px] pt-1">{description}</div>
        <div className="flex flex-wrap items-center gap-1.5 px-5 pb-4">{chips}</div>
        {children}
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-4 pt-1">
          <Toggle
            tone="os"
            label={copy.more}
            labelClassName="text-sm font-semibold text-muted-foreground"
            checked={createMore}
            onChange={(e) => {
              setCreateMore(e.target.checked);
              writeCreateMore(noun, e.target.checked);
            }}
          />
          {addNext && (
            <Button variant="secondary" onClick={() => void submit(addNext)} disabled={!ready || busy}>
              {addNext.label}
              <span className="font-mono text-xs font-normal touch:hidden">{submitAndAddShortcutLabel()}</span>
            </Button>
          )}
          <Button onClick={() => void submit()} disabled={!ready || busy}>
            Create {noun}
            <span className="font-mono text-xs font-normal touch:hidden">{submitShortcutLabel()}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
