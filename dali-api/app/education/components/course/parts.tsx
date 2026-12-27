import type { ReactNode } from "react";
import { SectionHeading } from "~/components/SectionHeading";
import { formatSessionWhen } from "~/lib/display";
import { APPLICATION_TZ } from "~/lib/timezone";
import { isSessionUpcoming } from "~/education/lib/session-time";

type Session = {
  id: string;
  sequence: number;
  title: string | null;
  datetime: string | Date;
  endsAt: string | Date;
  location: string | null;
};

export const sessionName = (s: Pick<Session, "sequence" | "title">) => s.title ?? `Session ${s.sequence}`;

export function nextUp<T extends Session>(sessions: T[], now = new Date()): T | null {
  return sessions.filter((s) => isSessionUpcoming(s, now)).sort((a, b) => +new Date(a.datetime) - +new Date(b.datetime))[0] ?? null;
}

/** Course times are lab time. Students get the "ET" label, instructors don't. */
export function sessionWhen(s: Pick<Session, "datetime" | "endsAt">, zone = false): string {
  return `${formatSessionWhen(s.datetime, s.endsAt, APPLICATION_TZ)}${zone ? " ET" : ""}`;
}

export function NextSession({ session, zone, action }: { session: Session; zone?: boolean; action: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="Next session" />
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-os-card border border-border bg-card px-5 py-4">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">{sessionName(session)}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {[sessionWhen(session, zone), session.location].filter(Boolean).join(". ")}
          </p>
        </div>
        {action}
      </div>
    </section>
  );
}

export function AboutCourse({ html, empty, actions, children }: { html: string; empty?: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="About this course" actions={actions} />
      <div className="rounded-os-card border border-border bg-card px-5 py-4">
        {children ??
          (html ? (
            <div className="prose prose-sm dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <p className="text-sm text-muted-foreground">{empty}</p>
          ))}
      </div>
    </section>
  );
}

export function FactRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-col gap-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right font-medium text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
