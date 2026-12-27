// Core-only detail for one PartnerReferral: the referrer's fields, Core notes,
// the reached-out toggle and the link to the resulting application.

import { partnerRecordHandle } from "~/partners/components/PartnerCrmNav";
import { PageTitle } from "~/components/PageTitle";
import { Pill } from "~/components/ui/Pill";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Form, redirect, useActionData, useFetcher, useLoaderData } from "react-router";
import {
  Handshake,
  Mail,
  Rocket,
  Snowflake,
  Undo2,
  UserCircle2,
} from "lucide-react";
import type { Route } from "./+types/core.partners.referrals.$id";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import {
  getReferralForCore,
  restoreReferralReachedOut,
  setReferralReachedOut,
  updateReferralCoreNotes,
} from "~/partners/lib/referrals.server";
import {
  linkReferralToApplication,
  listApplicationOptions,
} from "~/partners/lib/referral-status.server";
import { REFERRAL_STATUS_LABEL, REFERRAL_STATUS_MEANING } from "~/partners/lib/referral-status";
import { Combobox } from "~/components/ui/floating";
import {
  REFERRAL_TIER_BLURB,
  REFERRAL_TIER_LABEL,
  REFERRAL_TIER_PAYOUT_USD,
} from "~/partners/lib/referral-quiz";
import { coreHandle } from "~/core/coreNav";
import { relativeTime } from "~/lib/relative-time";
import { useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";
import { TextArea } from "~/components/ui/TextArea";

export const meta: Route.MetaFunction = ({ data }) => [
  {
    title: `${
      (data as { referral?: { partnerName: string } } | undefined)?.referral
        ?.partnerName ?? "Referral"
    } · Referrals · DALI OS`,
  },
];

export const handle = partnerRecordHandle(
  "/core/partners/referrals",
  (data) =>
    (data as { referral?: { partnerName?: string } } | undefined)?.referral
      ?.partnerName,
);

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const referral = await getReferralForCore(params.id);
  if (!referral) return redirect("/core/partners/referrals");
  const applications = await listApplicationOptions(
    referral.partnerApplicationId,
  );
  return { referral, applications };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData();
  const intent = String(form.get("intent"));

  if (intent === "save-notes") {
    const raw = String(form.get("coreNotes") ?? "").trim();
    await updateReferralCoreNotes({
      id: params.id,
      coreNotes: raw ? raw : null,
    });
    return { ok: true };
  }

  if (intent === "toggle-reached-out") {
    await setReferralReachedOut({
      id: params.id,
      reached: form.get("reached") === "1",
      actorUserId: auth.user.sub,
    });
    return { ok: true };
  }

  if (intent === "restore-reached-out") {
    const reachedOutAt = new Date(String(form.get("reachedOutAt") ?? ""));
    if (Number.isNaN(reachedOutAt.getTime()) || reachedOutAt.getTime() > Date.now()) {
      return Response.json({ error: "That date isn't valid." }, { status: 400 });
    }
    const result = await restoreReferralReachedOut({
      id: params.id,
      reachedOutAt,
      reachedOutByUserId: String(form.get("reachedOutByUserId") ?? "") || null,
      actorUserId: auth.user.sub,
    });
    if (!result.ok) return Response.json({ error: result.error }, { status: 409 });
    return { ok: true };
  }

  if (intent === "link-application") {
    const raw = String(form.get("partnerApplicationId") ?? "").trim();
    const result = await linkReferralToApplication(
      params.id,
      raw || null,
      auth.user.sub,
    );
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: 400 });
    }
    return { ok: true };
  }

  return Response.json({ error: "Unknown intent" }, { status: 400 });
}

const TIER_ICON = {
  Cold: Snowflake,
  Warm: Handshake,
  FullPitch: Rocket,
} as const;

export default function ReferralDetail() {
  const { referral } = useLoaderData<typeof loader>();
  return <ReferralRecord key={referral.id} />;
}

function ReferralRecord() {
  const { referral, applications } = useLoaderData<typeof loader>();
  const link = useFetcher<{ ok?: boolean; error?: string }>();
  const notesError = useActionData<{ error?: string }>()?.error;
  const Icon = TIER_ICON[referral.tier];
  const [notes, setNotes] = useState(referral.coreNotes ?? "");

  const toast = useToast();
  const mark = useFetcher<{ ok?: boolean; error?: string }>();
  const marking = mark.state !== "idle";
  const reached = !!referral.reachedOutAt;
  // Undo can be clicked after leaving this page, so posts name the referral's own URL.
  const post = (fields: Record<string, string>) =>
    void mark.submit(fields, { method: "post", action: `/core/partners/referrals/${referral.id}` });
  const cleared = useRef<Record<string, string> | null>(null);
  const handled = useRef<unknown>(null);

  useEffect(() => {
    if (mark.state !== "idle" || !mark.data || handled.current === mark.data) return;
    handled.current = mark.data;
    const before = cleared.current;
    cleared.current = null;
    if (!mark.data.ok) {
      toast.error(mark.data.error ?? "The referral couldn't be changed. Try again.");
    } else if (before) {
      toast.success("Marked as not reached out", {
        actions: [{ label: "Undo", onClick: () => post({ intent: "restore-reached-out", ...before }) }],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark.state, mark.data]);

  const linkError = link.state === "idle" ? link.data?.error : undefined;
  useEffect(() => {
    if (linkError) toast.error(linkError);
    // Same words twice are two refusals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkError, link.data]);

  return (
    <div className="flex max-w-reading flex-col gap-6">
      <PageBarMenuItems
        items={[
          reached && {
            group: "end",
            key: "not-reached-out",
            label: "Mark as not reached out",
            icon: Undo2,
            safety: "undo",
            onSelect: () => {
              cleared.current = {
                reachedOutAt: referral.reachedOutAt ?? "",
                reachedOutByUserId: referral.reachedOutBy?.id ?? "",
              };
              post({ intent: "toggle-reached-out", reached: "0" });
            },
          },
        ]}
      />
      <header className="flex items-start gap-4 max-md:flex-wrap">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
          <Icon className="size-icon-xl" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <PageTitle>
              {referral.partnerName}
            </PageTitle>
            <Pill dot={REFERRAL_STATUS_MEANING[referral.status]}>{REFERRAL_STATUS_LABEL[referral.status]}</Pill>
            <Pill>
              {REFERRAL_TIER_LABEL[referral.tier]} · ${REFERRAL_TIER_PAYOUT_USD[referral.tier]}
            </Pill>
          </div>
          <p className="text-sm text-muted-foreground">
            {REFERRAL_TIER_BLURB[referral.tier]}
          </p>
          <p className="text-xs text-muted-foreground">
            Received {relativeTime(referral.createdAt)}
            {referral.reachedOutAt && ` · Reached out ${relativeTime(referral.reachedOutAt)}`}
            {referral.reachedOutAt &&
              referral.reachedOutBy &&
              ` by ${referral.reachedOutBy.firstName} ${referral.reachedOutBy.lastName}`}
          </p>
        </div>
        {!reached && (
          <Button className="max-md:w-full" pending={marking} onClick={() => post({ intent: "toggle-reached-out", reached: "1" })}>
            Mark as reached out
          </Button>
        )}
      </header>

      <section className="flex flex-col gap-2 rounded-os-card bg-card px-5 py-4 border border-border">
        <span className="text-sm font-medium text-foreground">Partner application</span>
        <Combobox
          value={referral.partnerApplicationId ?? ""}
          ariaLabel="Partner application"
          placeholder="Link an application"
          emptyLabel="No applications match"
          options={[
            { value: "", label: "Not linked" },
            ...applications.map((a) => ({
              value: a.id,
              label: a.title,
              description: a.orgName ?? undefined,
            })),
          ]}
          onChange={(id) =>
            void link.submit(
              { intent: "link-application", partnerApplicationId: id },
              { method: "post" },
            )
          }
        />
        <p className="text-xs text-muted-foreground">
          When this application becomes a project, the referrer is told and
          DALI posts about it in Opportunities.
        </p>
      </section>

      <section className="rounded-os-card bg-card border border-border">
        <FieldRow label="Partner name" value={referral.partnerName} />
        <FieldRow
          label="Partner email"
          value={referral.partnerEmail}
          icon={<Mail className="size-icon-sm" />}
          mono
        />
        <FieldRow label="Organization" value={referral.partnerOrgName} />
        <FieldRow label="Affiliation" value={referral.partnerAffiliation} />
        <FieldRow label="Context" value={referral.context} multiline />
        {referral.tier === "FullPitch" && (
          <FieldRow label="The pitch" value={referral.pitchBody} multiline />
        )}
      </section>

      <section className="rounded-os-card bg-card px-5 py-4 border border-border">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
          <UserCircle2 className="size-icon" />
          Referred by
        </div>
        <div className="text-sm text-foreground">
          {referral.referredBy.firstName} {referral.referredBy.lastName}
        </div>
        {referral.referredBy.daliEmail && (
          <div className="text-xs text-muted-foreground">
            {referral.referredBy.daliEmail}
          </div>
        )}
      </section>

      <section className="rounded-os-card bg-card px-5 py-4 border border-border">
        <Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="save-notes" />
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-foreground">
              Core notes
            </span>
            <TextArea
              name="coreNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={5}
              placeholder="Internal notes: what Core has done, what to do next."
            />
          </label>
          {notesError && <p className="text-xs text-destructive">{notesError}</p>}
          <div className="flex items-center justify-end">
            <button
              type="submit"
              className={buttonClasses("secondary")}
            >
              Save notes
            </button>
          </div>
        </Form>
      </section>
    </div>
  );
}

function FieldRow({
  label,
  value,
  icon,
  multiline,
  mono,
}: {
  label: string;
  value: string | null;
  icon?: React.ReactNode;
  multiline?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-border px-5 py-3 last:border-0">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </span>
      {value ? (
        <span
          className={cn(
            "text-sm text-foreground",
            multiline && "whitespace-pre-wrap",
            mono && "font-mono text-xs",
          )}
        >
          {value}
        </span>
      ) : (
        <span className="text-sm text-muted-foreground">—</span>
      )}
    </div>
  );
}
