// Member fill/sign surface for one binding. Generalizes the confidentiality
// sign page: renders the in-force version with the member's fields interactive,
// validates + records the signature, and shows the signed copy afterward.

import { redirect, Link, useLoaderData, useActionData } from "react-router";
import { ShieldCheck, Download } from "lucide-react";
import type { Route } from "./+types/sign.$bindingId";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import type { DocBlock } from "~/collab/blocknote-server";
import { collectSigningFields, bakeSigningBody } from "~/lib/signing-fields";
import {
  getBindingStateForUser,
  isInMemberAudience,
  menteeCountersignState,
  getSignedCopyBody,
} from "~/signing/lib/state.server";
import type { SigningAudience } from "~/generated/prisma/enums";
import { recordSignature } from "~/signing/lib/sign.server";
import { menteesOf, mentorsOf } from "~/signing/lib/mentorship.server";
import { notifyCountersignRequest, sendCoSignedReceipts } from "~/signing/lib/notify.server";
import { resolveSigningVariablesForSigner } from "~/signing/lib/variables.server";
import { SigningFillView } from "~/signing/components/SigningFillView";
import { SignedCopy } from "~/signing/components/SignedCopy";
import { signedCopyView, type SignedCopyView } from "~/signing/lib/signed-copy.server";
import { buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { closedReason } from "~/signing/lib/closed";

async function resolveSigning(
  userId: string,
  bindingId: string,
  binding: {
    termId: string | null;
    document: { audience: SigningAudience; audienceGroupId: string | null };
  },
  request: Request,
): Promise<{ role: "member" | "mentee"; status: "signed" | "unsigned" } | null> {
  const [memberState, menteeState, inMemberAudience] = await Promise.all([
    getBindingStateForUser(userId, bindingId, "member"),
    menteeCountersignState(userId, bindingId, request),
    isInMemberAudience(userId, binding),
  ]);
  if (inMemberAudience && memberState.status !== "signed") return { role: "member", status: "unsigned" };
  if (menteeState !== "not_owed") {
    return { role: "mentee", status: menteeState === "signed" ? "signed" : "unsigned" };
  }
  if (memberState.status === "signed") return { role: "member", status: "signed" };
  return null;
}

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${(data as { name?: string } | undefined)?.name ?? "Sign"} · DALI OS` },
];

function isSafeNext(next: string | null): next is string {
  return !!next && next.startsWith("/") && !next.startsWith("//");
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const bindingId = params.bindingId!;

  const url = new URL(request.url);
  const nextRaw = url.searchParams.get("next");
  const next = isSafeNext(nextRaw) ? nextRaw : null;

  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      id: true,
      versionId: true,
      termId: true,
      scopeKey: true,
      rescindedAt: true,
      rescindNote: true,
      document: {
        select: {
          name: true,
          audience: true,
          audienceGroupId: true,
          requiresMenteeCountersign: true,
          archivedAt: true,
        },
      },
      version: { select: { body: true } },
      term: { select: { code: true } },
      signatures: {
        where: { roleKey: "supervisor" },
        orderBy: { signedAt: "desc" },
        select: { typedName: true },
        take: 1,
      },
    },
  });
  if (!binding) return redirect("/sign");

  // Gate direct access + pick the slot this user fills. Confidentiality
  // (HiringCycle) never lands here.
  const signing = await resolveSigning(userId, bindingId, binding, request);
  if (!signing) return redirect("/");
  const { role: signerRole, status } = signing;
  const closed = closedReason(binding);
  if (closed && status === "unsigned") {
    return { status: "closed" as const, name: binding.document.name, closed, note: binding.rescindNote };
  }

  // Drives the mentor's "signed" screen copy. A mentor's receipt is deferred (see
  // the sign action's deferReceipt) ONLY when they actually have mentees — so only
  // then should the screen say "once your mentee countersigns, the copy is emailed
  // to you both." A mentor with no mentees got their receipt immediately, and a
  // mentor whose mentees have all countersigned already has the co-signed copy;
  // both see the normal "a copy has been emailed" line. Mentees have their own copy.
  let coSigned = false;
  if (
    signerRole === "member" &&
    status === "signed" &&
    binding.document.requiresMenteeCountersign &&
    binding.termId
  ) {
    const menteeIds = await menteesOf(userId, binding.termId);
    if (menteeIds.length > 0) {
      const countersigned = await prisma.signingSignature.count({
        where: {
          bindingId,
          roleKey: "mentee",
          versionId: binding.versionId,
          signerUserId: { in: menteeIds },
        },
      });
      // Still waiting on at least one mentee → the receipt is genuinely pending.
      coSigned = countersigned < menteeIds.length;
    }
  }

  const supervisorName = binding.signatures[0]?.typedName ?? "";
  const variables = await resolveSigningVariablesForSigner(userId, {
    supervisorName,
    termCode: binding.term?.code ?? undefined,
    role: signerRole,
    termId: binding.termId ?? undefined,
  });

  // Convert-on-read: the fill surface and field validation walk block JSON;
  // legacy ProseMirror version rows are normalized here (never rewritten).
  let body = ensureBlocks(binding.version.body);

  // Mentee countersigning: bake their mentor's captured member fields into the
  // body so the mentor's completed signature renders read-only while the mentee
  // fills their own "mentee" fields. Use the EARLIEST-signed mentor when the
  // mentee has more than one (deterministic; the mentee owes a single ack).
  if (signerRole === "mentee" && binding.termId) {
    const mentorIds = await mentorsOf(userId, binding.termId);
    if (mentorIds.length > 0) {
      const mentorSig = await prisma.signingSignature.findFirst({
        where: {
          bindingId,
          roleKey: "member",
          versionId: binding.versionId,
          signerUserId: { in: mentorIds },
        },
        orderBy: { signedAt: "asc" },
        select: { fieldValues: true },
      });
      if (mentorSig?.fieldValues && typeof mentorSig.fieldValues === "object") {
        body = bakeSigningBody(body, {
          fieldValues: mentorSig.fieldValues as Record<string, unknown>,
        }) as DocBlock[];
      }
    }
  }

  const fields = collectSigningFields(body);

  let signedCopy: SignedCopyView = { legacyHtml: null, blocks: null };
  if (status === "signed") {
    signedCopy = signedCopyView(
      (await getSignedCopyBody(bindingId, userId, signerRole)) ?? binding.version.body,
    );
  }

  return {
    name: binding.document.name,
    bindingId,
    body,
    signedLegacyHtml: signedCopy.legacyHtml,
    signedBlocks: signedCopy.blocks,
    variables,
    fields,
    status,
    signerRole,
    coSigned,
    rescinded: closed === "rescinded",
    note: binding.rescindNote,
    next,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const bindingId = params.bindingId!;
  const formData = await request.formData();
  if ((formData.get("intent") as string) !== "sign") return null;

  const nextRaw = formData.get("next") as string | null;
  const next = isSafeNext(nextRaw) ? nextRaw : null;

  let fieldValues: Record<string, unknown> = {};
  try {
    fieldValues = JSON.parse((formData.get("fieldValues") as string) || "{}");
  } catch {
    return { error: "Could not read your inputs — please try again." };
  }

  // Re-derive the role server-side (never trust a client-posted role): the same
  // gate the loader used decides whether this is a member signature or a mentee
  // countersignature.
  const userId = auth.user.sub;
  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      termId: true,
      document: { select: { audience: true, audienceGroupId: true, requiresMenteeCountersign: true } },
    },
  });
  if (!binding) return { error: "Agreement not found." };
  const signing = await resolveSigning(userId, bindingId, binding, request);
  if (!signing || signing.status === "signed") {
    return { error: "You can't sign this document right now." };
  }
  const roleKey = signing.role;

  // Co-signed receipt handling: when the countersign flow is live, hold the
  // thank-you email so it carries BOTH signatures. A mentor with mentees waits
  // for the countersignature; the mentee's sign then emails the fully co-signed
  // copy to the mentee AND their signed mentor(s). A mentorless mentor (or a
  // non-countersign doc) still gets an immediate receipt — nothing
  // is coming to wait for.
  const countersignActive = binding.document.requiresMenteeCountersign;
  let deferReceipt = false;
  if (roleKey === "mentee") {
    deferReceipt = true; // the co-signed receipts are sent below instead
  } else if (countersignActive && binding.termId) {
    deferReceipt = (await menteesOf(userId, binding.termId)).length > 0;
  }

  const result = await recordSignature({
    bindingId,
    signerUserId: userId,
    fieldValues,
    request,
    roleKey,
    sendReceipt: !deferReceipt,
  });
  if (!result.ok) return { error: result.error };

  // Fire-and-forget follow-ups (the signature is already durably recorded). A
  // mentor signing a countersign agreement asks their mentees to countersign; a
  // mentee countersigning sends the co-signed receipt to everyone who's signed.
  if (roleKey === "member") {
    void notifyCountersignRequest(bindingId, userId).catch((err) =>
      console.error("[signing] countersign notify failed:", err),
    );
  } else if (roleKey === "mentee") {
    void sendCoSignedReceipts(bindingId, userId).catch((err) =>
      console.error("[signing] co-signed receipts failed:", err),
    );
  }

  // Land on the signed confirmation view (not the inbox) so the signer gets an
  // explicit "you're done" screen with the emailed-copy note + download. Carry
  // `next` so Continue still returns them to where they came from.
  const signedUrl = `/sign/${bindingId}${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return redirect(signedUrl);
}

export default function SignBindingPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  if (data.status === "closed") {
    return (
      <div className="max-w-3xl mx-auto py-10">
        <h1 className="sr-only">{data.name}</h1>
        <EmptyState
          art="page-seal"
          title={data.closed === "rescinded" ? `${data.name} was withdrawn` : `${data.name} is closed`}
          actions={
            <Link to="/sign" className={buttonClasses("secondary", "sm")}>
              Documents to sign
            </Link>
          }
        >
          {data.closed === "rescinded"
            ? "You don't need to sign it. If a corrected version is needed, you'll get a new request."
            : "This agreement is no longer accepting signatures."}
          {data.note ? ` Reason: ${data.note}` : ""}
        </EmptyState>
      </div>
    );
  }

  if (data.status === "signed") {
    return (
      <div className="max-w-3xl mx-auto py-10 space-y-6">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-6 h-6 text-os-green" />
            <h1 className="text-2xl font-bold text-foreground">
              You have {data.signerRole === "mentee" ? "countersigned" : "signed"} {data.name}
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            {data.rescinded
              ? `This agreement was withdrawn and is no longer in force. Your signed copy is kept here.${data.note ? ` Reason: ${data.note}` : ""}`
              : data.signerRole === "mentee"
                ? "Thanks for countersigning. A co-signed copy has been emailed to you and is available to download below."
                : data.coSigned
                  ? "Thanks for signing. As each mentee you mentor countersigns, you're emailed their co-signed copy. It's always available to download below."
                  : "Thanks for signing. A copy has been emailed to you and is available to download below."}
          </p>
        </div>
        <SignedCopy legacyHtml={data.signedLegacyHtml} blocks={data.signedBlocks} />
        <div className="flex items-center gap-3">
          <Link
            to={data.next ?? "/sign"}
            className={buttonClasses("primary", "md")}
          >
            Continue
          </Link>
          <a
            href={`/sign/${data.bindingId}/pdf`}
            className={buttonClasses("secondary", "md")}
          >
            <Download className="w-4 h-4" /> Download PDF
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto py-10 space-y-6">
      <h1 className="text-2xl font-bold text-foreground">{data.name}</h1>
      <p className="text-sm text-muted-foreground">
        {data.signerRole === "mentee"
          ? "Your mentor has signed this agreement. Review it below and add your signature to countersign."
          : "Please read the agreement below and complete your fields to sign."}
      </p>
      <SigningFillView
        body={data.body}
        variables={data.variables}
        fields={data.fields}
        next={data.next}
        error={actionData?.error}
        signerRole={data.signerRole}
      />
    </div>
  );
}
