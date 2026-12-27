import {
  useCallback,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle } from "lucide-react";
import { DialogContext } from "./dialog-context";
import { Z } from "./z";
import { TextArea } from "./TextArea";
import { TextInput } from "./TextInput";
import { MODAL_TITLE_CLASS, Modal, ModalFooter } from "~/components/Modal";
import { Button, buttonClasses, type ButtonTone, type ButtonVariant } from "~/components/ui/Button";

/**
 * App-wide confirm/prompt dialogs — a styled, accessible, dark-mode-aware
 * replacement for native `window.confirm` / `window.prompt`. The API is
 * promise-based so call sites read like the native ones they replace:
 *
 *   const dialog = useDialog();
 *   if (!(await dialog.confirm({ title: "Delete file?", tone: "destructive" }))) return;
 *   const name = await dialog.prompt({ title: "New folder", label: "Folder name" });
 *
 * By default the dialog stays "dumb": it resolves and closes immediately. Any
 * async work (fetcher submit, network) stays with the caller and keeps its own
 * pending UI, exactly matching native `confirm()` semantics.
 *
 * Pass `onConfirm` when the action's failure has nowhere else to surface — the
 * dialog then holds itself open, disables both buttons, and shows the returned
 * message inline so the user can retry without reopening it.
 */

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `destructive` renders the confirm button in brand red and shows a warning icon. */
  tone?: "default" | "destructive";
  /** Closes the question as cancelled, once there is nothing left to ask about. */
  signal?: AbortSignal;
  /** Override the leading icon (defaults to a warning triangle for destructive). */
  icon?: ReactNode;
  /**
   * Opt into holding the dialog open while the action runs. Both buttons
   * disable, and a returned string renders as an inline error with the dialog
   * still up so the user can retry or cancel. Resolve `void` to close and
   * settle the `confirm()` promise as `true`.
   *
   * Omit it for the default fire-and-forget behaviour, where the dialog closes
   * the moment the user confirms and the caller owns its own pending UI.
   */
  onConfirm?: () => Promise<string | void>;
}

export interface PromptOptions {
  title: string;
  description?: ReactNode;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `destructive` renders the confirm button in brand red and shows a warning icon. */
  tone?: "default" | "destructive";
  /** Return an error message to block submission, or null to allow it. */
  validate?: (value: string) => string | null;
  multiline?: boolean;
}

export interface ChoiceOption {
  value: string;
  label: string;
  description?: string;
}

export interface ChoiceOptions {
  title: string;
  description?: ReactNode;
  /** Rendered as a vertical list of buttons; picking one resolves its value. */
  options: ChoiceOption[];
  /** The option in effect now: marked "Current" and not pickable. */
  selected?: string;
  cancelLabel?: string;
}

export interface ChooseAction<T extends string> {
  value: T;
  label: string;
  variant?: ButtonVariant;
  tone?: ButtonTone;
}

export interface ChooseOptions<T extends string> {
  title: string;
  description?: ReactNode;
  cancelLabel?: string;
  /** The footer buttons after Cancel, left to right. The last one is the main one and takes focus. */
  actions: ChooseAction<T>[];
}

export interface DialogApi {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
  /** Multi-option chooser. Resolves the picked option's value, or null on
   * cancel/dismiss — dismiss is NEVER coerced into an option. */
  choice: (opts: ChoiceOptions) => Promise<string | null>;
  /** A question with more than one way forward, as footer buttons. Null on cancel. */
  choose: <T extends string>(opts: ChooseOptions<T>) => Promise<T | null>;
}

type ActiveDialog =
  | { kind: "confirm"; opts: ConfirmOptions }
  | { kind: "prompt"; opts: PromptOptions }
  | { kind: "choice"; opts: ChoiceOptions }
  | { kind: "choose"; opts: ChooseOptions<string> };

export function DialogProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveDialog | null>(null);
  const resolverRef = useRef<((value: boolean | string | null) => void) | null>(
    null,
  );

  const settle = useCallback((value: boolean | string | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setActive(null);
    resolve?.(value);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        // A dialog already open? Resolve it as cancelled before replacing it.
        resolverRef.current?.(false);
        const mine = resolve as (v: boolean | string | null) => void;
        resolverRef.current = mine;
        setActive({ kind: "confirm", opts });
        opts.signal?.addEventListener(
          "abort",
          () => {
            if (resolverRef.current === mine) settle(false);
          },
          { once: true },
        );
      }),
    [settle],
  );

  const prompt = useCallback(
    (opts: PromptOptions) =>
      new Promise<string | null>((resolve) => {
        resolverRef.current?.(null);
        resolverRef.current = resolve as (v: boolean | string | null) => void;
        setActive({ kind: "prompt", opts });
      }),
    [],
  );

  const choice = useCallback(
    (opts: ChoiceOptions) =>
      new Promise<string | null>((resolve) => {
        resolverRef.current?.(null);
        resolverRef.current = resolve as (v: boolean | string | null) => void;
        setActive({ kind: "choice", opts });
      }),
    [],
  );

  const choose = useCallback(
    <T extends string>(opts: ChooseOptions<T>) =>
      new Promise<T | null>((resolve) => {
        resolverRef.current?.(null);
        resolverRef.current = resolve as (v: boolean | string | null) => void;
        setActive({ kind: "choose", opts });
      }),
    [],
  );

  const value = useMemo(
    () => ({ confirm, prompt, choice, choose }),
    [confirm, prompt, choice, choose],
  );

  return (
    <DialogContext.Provider value={value}>
      {children}
      {active?.kind === "confirm" && (
        <ConfirmDialogView
          opts={active.opts}
          onCancel={() => settle(false)}
          onConfirm={() => settle(true)}
        />
      )}
      {active?.kind === "prompt" && (
        <PromptDialogView
          opts={active.opts}
          onCancel={() => settle(null)}
          onConfirm={(v) => settle(v)}
        />
      )}
      {active?.kind === "choice" && (
        <ChoiceDialogView
          opts={active.opts}
          onCancel={() => settle(null)}
          onPick={(v) => settle(v)}
        />
      )}
      {active?.kind === "choose" && (
        <ChooseDialogView opts={active.opts} onCancel={() => settle(null)} onPick={(v) => settle(v)} />
      )}
    </DialogContext.Provider>
  );
}

/** The leading warning triangle every destructive dialog wears. */
function warningIcon() {
  return (
    <AlertTriangle
     className="size-icon-lg text-destructive shrink-0 mt-0.5"
      aria-hidden
    />
  );
}

function ConfirmDialogView({
  opts,
  onCancel,
  onConfirm,
}: {
  opts: ConfirmOptions;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const destructive = opts.tone === "destructive";
  // Non-destructive: focus the primary button so Enter confirms (like native
  // confirm). Destructive: leave focus on Cancel (first focusable) so an
  // accidental Enter doesn't delete anything.
  const confirmRef = useRef<HTMLButtonElement>(null);
  const icon = opts.icon ?? (destructive ? warningIcon() : null);
  // Only set when the caller passed `onConfirm` — see ConfirmOptions.onConfirm.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (!opts.onConfirm) {
      onConfirm();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const message = await opts.onConfirm();
      if (message) {
        setError(message);
        setBusy(false);
        return;
      }
      onConfirm();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      layer={Z.top}
      onClose={onCancel}
      labelledBy={titleId}
      initialFocusRef={destructive ? undefined : confirmRef}
      disableEscape={busy}
    >
      <div className="flex items-start gap-3">
        {icon}
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className={MODAL_TITLE_CLASS}>
            {opts.title}
          </h2>
          {opts.description && (
            <div className="mt-1 text-sm text-muted-foreground">
              {opts.description}
            </div>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <ModalFooter onCancel={onCancel} cancelLabel={opts.cancelLabel} cancelDisabled={busy}>
        <button
          ref={confirmRef}
          type="button"
          onClick={() => void handleConfirm()}
          disabled={busy}
          className={buttonClasses(destructive ? "destructive" : "primary")}
        >
          {opts.confirmLabel ?? "Confirm"}
        </button>
      </ModalFooter>
    </Modal>
  );
}

function PromptDialogView({
  opts,
  onCancel,
  onConfirm,
}: {
  opts: PromptOptions;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [value, setValue] = useState(opts.defaultValue ?? "");
  const [error, setError] = useState<string | null>(null);
  // A type-to-confirm delete is the highest-stakes dialog in the app, so it
  // wears the same warning triangle and red confirm button as a plain
  // destructive confirm rather than reading as an ordinary prompt.
  const destructive = opts.tone === "destructive";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = opts.validate?.(value) ?? null;
    if (err) {
      setError(err);
      return;
    }
    onConfirm(value);
  };

  return (
    <Modal open layer={Z.top} onClose={onCancel} labelledBy={titleId} initialFocusRef={inputRef} isDirty={false}>
      <form onSubmit={submit} className="os-form">
        <div className="flex items-start gap-3">
          {destructive && warningIcon()}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className={MODAL_TITLE_CLASS}>
              {opts.title}
            </h2>
            {opts.description && (
              <p className="mt-1 text-sm text-muted-foreground">
                {opts.description}
              </p>
            )}
          </div>
        </div>
        <label className="mt-4 block">
          {opts.label && (
            <span className="mb-1 block text-sm font-medium text-foreground">
              {opts.label}
            </span>
          )}
          {opts.multiline ? (
            <TextArea
              ref={inputRef}
              rows={4}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={opts.placeholder}
              invalid={!!error}
              aria-describedby={error ? `${titleId}-error` : undefined}
            />
          ) : (
            <TextInput
              ref={inputRef}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={opts.placeholder}
              invalid={!!error}
              aria-describedby={error ? `${titleId}-error` : undefined}
            />
          )}
        </label>
        {error && (
          <p id={`${titleId}-error`} role="alert" className="mt-1.5 text-xs text-destructive">
            {error}
          </p>
        )}
        <ModalFooter onCancel={onCancel} cancelLabel={opts.cancelLabel}>
          <button
            type="submit"
            className={buttonClasses(destructive ? "destructive" : "primary")}
          >
            {opts.confirmLabel ?? "Save"}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

function ChoiceDialogView({
  opts,
  onCancel,
  onPick,
}: {
  opts: ChoiceOptions;
  onCancel: () => void;
  onPick: (value: string) => void;
}) {
  const titleId = useId();
  return (
    <Modal open layer={Z.top} onClose={onCancel} labelledBy={titleId}>
      <h2 id={titleId} className={MODAL_TITLE_CLASS}>
        {opts.title}
      </h2>
      {opts.description && (
        <div className="mt-1 text-sm text-muted-foreground">{opts.description}</div>
      )}
      <div className="mt-4 flex flex-col gap-2">
        {opts.options.map((o) => {
          const current = o.value === opts.selected;
          return (
          <button
            key={o.value}
            type="button"
            disabled={current}
            aria-current={current ? "true" : undefined}
            onClick={() => onPick(o.value)}
            className={`w-full rounded-os-item border bg-popover px-3.5 py-2.5 text-left text-sm text-foreground transition-colors focus-visible:border-os-accent-ink focus-visible:outline-none ${
              current ? "cursor-default border-os-accent-ink" : "border-border hover:border-os-container-hi"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-medium">{o.label}</span>
              {current && <span className="text-xs font-semibold text-os-accent-ink">Current</span>}
            </span>
            {o.description && (
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {o.description}
              </span>
            )}
          </button>
          );
        })}
      </div>
      <ModalFooter onCancel={onCancel} cancelLabel={opts.cancelLabel}>
        {null}
      </ModalFooter>
    </Modal>
  );
}

function ChooseDialogView({
  opts,
  onCancel,
  onPick,
}: {
  opts: ChooseOptions<string>;
  onCancel: () => void;
  onPick: (value: string) => void;
}) {
  const titleId = useId();
  const mainRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal open layer={Z.top} onClose={onCancel} labelledBy={titleId} initialFocusRef={mainRef}>
      <h2 id={titleId} className={MODAL_TITLE_CLASS}>
        {opts.title}
      </h2>
      {opts.description && <div className="mt-1 text-sm text-muted-foreground">{opts.description}</div>}
      <ModalFooter onCancel={onCancel} cancelLabel={opts.cancelLabel}>
        {opts.actions.map((a, i) => (
          <Button
            key={a.value}
            ref={i === opts.actions.length - 1 ? mainRef : undefined}
            variant={a.variant}
            tone={a.tone}
            onClick={() => onPick(a.value)}
          >
            {a.label}
          </Button>
        ))}
      </ModalFooter>
    </Modal>
  );
}

export function useDialog(): DialogApi {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error("useDialog must be used within a DialogProvider");
  }
  return ctx;
}

/**
 * Guard a `<form>` / RR `<Form>` submission behind a confirm dialog. Returns a
 * factory so it is safe to call inside `.map()`:
 *
 *   const confirmSubmit = useConfirmSubmit();
 *   <Form onSubmit={confirmSubmit({ title: "Delete group?", tone: "destructive" })}>
 *
 * On first submit it blocks and opens the dialog; on confirm it re-submits the
 * same form (armed via a WeakSet so the second pass falls straight through to
 * the fetcher/router submission).
 *
 * A form with several submit buttons passes a function instead, and picks the
 * dialog off the button that was clicked — returning null for the ones that
 * submit straight through:
 *
 *   <Form onSubmit={confirmSubmit((submitter) =>
 *     submitter?.value === "delete" ? { title: "Delete?", tone: "destructive" } : null,
 *   )}>
 */
/** Picks the dialog for whichever submit button was clicked; null submits through. */
type ConfirmOptionsForSubmitter = (
  submitter: HTMLButtonElement | HTMLInputElement | null,
) => ConfirmOptions | null;

export function useConfirmSubmit() {
  const { confirm } = useDialog();
  const armedRef = useRef<WeakSet<HTMLFormElement>>(new WeakSet());

  return useCallback(
    (opts: ConfirmOptions | ConfirmOptionsForSubmitter) =>
      async (e: React.FormEvent<HTMLFormElement>) => {
        const form = e.currentTarget;
        if (armedRef.current.has(form)) {
          armedRef.current.delete(form);
          return; // second pass: let the real submission proceed
        }
        // The clicked button carries the intent on a multi-submit form, so it
        // has to survive into the re-submit below or the action loses it.
        const submitter = (e.nativeEvent as SubmitEvent).submitter as
          | HTMLButtonElement
          | HTMLInputElement
          | null;
        const resolved = typeof opts === "function" ? opts(submitter) : opts;
        if (!resolved) return; // no confirm for this button
        e.preventDefault();
        if (await confirm(resolved)) {
          armedRef.current.add(form);
          form.requestSubmit(submitter);
        }
      },
    [confirm],
  );
}
