import { cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from "react";
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  safePolygon,
  shift,
  useDismiss,
  useFloating,
  useHover,
  useInteractions,
  useMergeRefs,
  useRole,
} from "@floating-ui/react";
import { Z } from "~/components/ui/z";
import type { HoverModel, Tone } from "./hover";
import { TONE_DOT } from "./tones";

function Dot({ tone }: { tone: Tone }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${TONE_DOT[tone]}`} />;
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</p>;
}

export function HoverBody({ model }: { model: HoverModel }) {
  switch (model.kind) {
    case "epic":
      return (
        <div className="flex flex-col gap-2">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Dot tone={model.status.tone} />
            <span>{model.summary}</span>
          </p>
          {(model.stories.length > 0 || model.unstoried) && (
            <ul className="flex flex-col gap-1 border-t border-border pt-2">
              {model.stories.map((s, i) => (
                <li key={i} className="flex items-center gap-1.5 text-xs text-foreground">
                  <Dot tone={s.tone} />
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <span className="text-muted-foreground">{s.progress}</span>
                </li>
              ))}
              {model.unstoried && <li className="text-xs text-muted-foreground">{model.unstoried}</li>}
            </ul>
          )}
          {model.hint && <p className="text-[11px] text-muted-foreground">{model.hint}</p>}
        </div>
      );
    case "story":
      return (
        <div className="flex flex-col gap-2">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          {model.line && <p className="text-xs italic text-muted-foreground">{model.line}</p>}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Dot tone={model.status.tone} />
            <span>{model.meta}</span>
          </p>
          {model.tasks.length > 0 && (
            <ul className="flex flex-col gap-1 border-t border-border pt-2">
              {model.tasks.map((t, i) => (
                <li key={i} className="flex items-center gap-1.5 text-xs text-foreground">
                  <Dot tone={t.tone} />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.carried && <span className="text-muted-foreground">{t.carried}</span>}
                  {t.owner && <span className="text-muted-foreground">{t.owner}</span>}
                </li>
              ))}
            </ul>
          )}
          {model.hint && <p className="text-[11px] text-muted-foreground">{model.hint}</p>}
        </div>
      );
    case "milestone":
      return (
        <div className="flex flex-col gap-1.5">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          <p className="text-xs text-muted-foreground">
            {model.dates}
            {model.due && <span className="font-medium text-foreground"> · {model.due}</span>}
          </p>
          {model.notes && <p className="text-xs text-foreground">{model.notes}</p>}
          {model.also && model.also.length > 0 && (
            <ul className="flex flex-col gap-1 border-t border-border/60 pt-1.5">
              {model.also.map((t, i) => (
                <li key={i} className="text-xs font-medium text-foreground">
                  {t}
                </li>
              ))}
            </ul>
          )}
          {model.footer && <p className="text-[11px] text-muted-foreground">{model.footer}</p>}
        </div>
      );
    case "offering":
      return (
        <div className="flex flex-col gap-1.5">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          {model.dates && <p className="text-xs text-muted-foreground">{model.dates}</p>}
          <p className="text-xs text-foreground">{model.sessions}</p>
          <p className="text-xs text-foreground">{model.openTasks}</p>
          {model.draft && <p className="text-xs text-muted-foreground">Draft, not published yet.</p>}
          {model.hint && <p className="text-[11px] text-muted-foreground">{model.hint}</p>}
        </div>
      );
    case "attention":
      return (
        <div className="flex flex-col gap-1.5">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          <p className="text-xs text-muted-foreground">{model.body}</p>
        </div>
      );
    case "week":
      return (
        <div className="flex flex-col gap-1.5">
          <Kicker>{model.kicker}</Kicker>
          <p className="font-heading text-sm font-semibold text-foreground">{model.title}</p>
          <p className="text-xs text-muted-foreground">{model.dates}</p>
          {model.counts && <p className="text-xs text-foreground">{model.counts}</p>}
          {model.hint && <p className="text-[11px] text-muted-foreground">{model.hint}</p>}
        </div>
      );
  }
}

export function HoverCard({
  model,
  children,
  delay = 350,
  actions,
}: {
  model: HoverModel;
  children: ReactElement;
  delay?: number;
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  const hover = useHover(context, { move: false, delay: { open: delay, close: 80 }, handleClose: safePolygon() });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, dismiss, role]);
  const childRef = (children as { ref?: unknown }).ref ?? (children.props as { ref?: unknown }).ref;
  const ref = useMergeRefs([refs.setReference, childRef as never]);
  const trigger = isValidElement(children)
    ? cloneElement(children, {
        ...getReferenceProps(children.props as Record<string, unknown>),
        ref,
      } as Record<string, unknown>)
    : children;
  return (
    <>
      {trigger}
      {open && (
        <FloatingPortal>
          <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} className={Z.tooltip}>
            <div
              data-hover-card={model.kind}
              className="w-[300px] max-w-[calc(100vw-16px)] rounded-os-item border border-os-container bg-os-card px-3 py-2.5 shadow-[0_16px_40px_var(--color-os-shadow)]"
            >
              <HoverBody model={model} />
              {actions && <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border pt-2">{actions}</div>}
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
