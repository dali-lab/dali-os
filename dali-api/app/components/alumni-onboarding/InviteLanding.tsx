import { useRef, useState, type FormEvent } from "react";
import { Form, Link } from "react-router";
import { AuthShellV2, AuthNotice } from "~/components/auth/v2";
import { Button, buttonClasses } from "~/components/ui/Button";
import { BlockWall, clearWall, writeWall } from "~/components/alumni-onboarding/Wall";
import { TermStrip, stripTerms, termTile } from "~/components/alumni-onboarding/TermStrip";
import { prefersReducedMotion } from "~/lib/reduced-motion";
import { pluralize, projectsLine, type InviteHistory } from "~/alumni/lib/alumni-onboarding";

export type InviteLandingData =
  | { status: "valid"; firstName: string; history: InviteHistory; signedInAs: string | null }
  | { status: "unavailable" };

export const INVITE_PHOTO = {
  src: "/alumni/invite-technigala-26f.jpg",
  alt: "The DALI letters signed by members at Technigala",
  caption: "Technigala, fall 2026",
  credit: "Photo by Sean Hughes '28",
};

const FLIGHT_MS = 520;
const FLIGHT_STAGGER_MS = 45;

function InviteMedia() {
  return (
    <figure className="flex min-h-0 flex-1 flex-col justify-center gap-3 motion-safe:animate-auth-rise" style={{ animationDelay: "120ms" }}>
      <img
        src={INVITE_PHOTO.src}
        alt={INVITE_PHOTO.alt}
        width={1400}
        height={933}
        className="aspect-[3/2] max-h-[46vh] w-full rounded-os-item object-cover object-[60%_55%]"
      />
      <figcaption className="text-sm text-os-muted">
        {INVITE_PHOTO.caption} · {INVITE_PHOTO.credit}
      </figcaption>
    </figure>
  );
}

function termsRange(history: InviteHistory): string {
  const first = history.terms[0]?.code;
  const last = history.terms[history.terms.length - 1]?.code;
  if (!first || !last) return "";
  return first === last ? first : `${first} to ${last}`;
}

function flyStripIntoWall(root: HTMLElement | null, count: number): Promise<void> | null {
  if (!root || count === 0 || prefersReducedMotion()) return null;
  const animations: Animation[] = [];
  for (let i = 0; i < count; i++) {
    const tile = root.querySelector<HTMLElement>(`[data-strip-tile="${i}"]`);
    const slot = document.querySelector<HTMLElement>(`[data-wall-slot="${i}"]`);
    if (!tile || !slot || typeof tile.animate !== "function") return null;
    const from = tile.getBoundingClientRect();
    const to = slot.getBoundingClientRect();
    animations.push(
      tile.animate(
        [
          { transform: "none" },
          { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`, transformOrigin: "top left" },
        ],
        { duration: FLIGHT_MS, delay: i * FLIGHT_STAGGER_MS, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" },
      ),
    );
  }
  return Promise.all(animations.map((a) => a.finished)).then(() => undefined);
}

export function InviteLanding({
  data,
  requested,
  submitting,
}: {
  data: InviteLandingData;
  requested: boolean;
  submitting: boolean;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const flown = useRef(false);
  const [landed, setLanded] = useState(0);
  useState(() => {
    if (typeof window !== "undefined") clearWall();
    return true;
  });

  if (data.status !== "valid") {
    return (
      <AuthShellV2
        title="This link has expired or was already used."
        brand={{ media: <InviteMedia />, visual: <BlockWall filled={0} /> }}
        wide
        hideLegal
      >
        {requested ? (
          <AuthNotice
            tone="success"
            message="If this link came from DALI OS, a new one is on its way to the address it was sent to."
          />
        ) : (
          <Form method="post" className="flex flex-col gap-3">
            <input type="hidden" name="intent" value="new-link" />
            <Button type="submit" solid className="w-full" disabled={submitting}>
              {submitting ? "Sending…" : "Email me a new link"}
            </Button>
            <Link to="/login" className="text-center text-sm font-bold text-os-accent-ink hover:text-os-accent-hover">
              Sign in
            </Link>
          </Form>
        )}
      </AuthShellV2>
    );
  }

  const { firstName, history, signedInAs } = data;
  const range = termsRange(history);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (flown.current) return;
    const count = stripTerms(history.terms).length;
    const motifs = stripTerms(history.terms).map((t, i) => termTile(i, t).motif);
    writeWall({ placed: count, motifs });
    const flight = flyStripIntoWall(stripRef.current, count);
    if (!flight) return;
    e.preventDefault();
    const form = e.currentTarget;
    setTimeout(() => setLanded(count), FLIGHT_MS);
    void flight.then(() => {
      flown.current = true;
      form.requestSubmit();
    });
  };

  return (
    <AuthShellV2
      title={`Welcome back to DALI, ${firstName}.`}
      brand={{ media: <InviteMedia />, visual: <BlockWall filled={landed} /> }}
      header={
        <div className="mb-6 flex flex-col gap-2">
          <div className="text-sm font-bold text-os-muted">
            {history.classYear ? `Class of ${history.classYear} · Alumni` : "Alumni"}
          </div>
          <h1 className="font-os text-[28px] font-extrabold leading-[34px] tracking-tight text-foreground">
            Welcome back to DALI, {firstName}.
          </h1>
          <p className="text-[15px] leading-normal text-muted-foreground">
            Your alumni profile starts from the projects and roles DALI has on record.
          </p>
        </div>
      }
      wide
      hideLegal
    >
      {history.terms.length > 0 ? (
        <section className="mb-7 flex flex-col gap-3" ref={stripRef}>
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-bold text-os-muted">Your time at DALI</h2>
            <p className="text-md font-bold text-foreground">
              {pluralize(history.projectCount, "project")}
              {range ? ` · ${range}` : ""}
            </p>
          </div>
          <TermStrip terms={history.terms} />
          {history.projectNames.length > 0 ? (
            <p className="text-sm leading-[19px] text-muted-foreground">{projectsLine(history.projectNames)}</p>
          ) : null}
        </section>
      ) : null}

      {signedInAs ? (
        <div role="status" className="mb-5 rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-muted-foreground">
          This browser is signed in as {signedInAs}. This invite is for {firstName}.
        </div>
      ) : null}

      <Form method="post" onSubmit={onSubmit} className="flex flex-col gap-3">
        <Button type="submit" solid className="w-full" disabled={submitting}>
          {signedInAs ? `Sign out and continue as ${firstName}` : `Continue as ${firstName}`}
        </Button>
        {signedInAs ? (
          <Link to="/" className={buttonClasses("ghost", "md", "w-full")}>
            Stay as {signedInAs}
          </Link>
        ) : (
          <Link to="/login" className="text-center text-sm font-bold text-os-accent-ink hover:text-os-accent-hover">
            Sign in with a different account
          </Link>
        )}
      </Form>
    </AuthShellV2>
  );
}
