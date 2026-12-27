import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { useOsChrome } from "~/components/os-chrome";
import { useState } from "react";
import { Link, useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import { Coffee, FileText } from "lucide-react";
import type { Route } from "./+types/coffee-chats.$id";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { Button, buttonClasses } from "~/components/ui/Button";
import { loadCoffeeChat, respondToCoffeeChat } from "~/members/lib/coffee-chat.server";
import { inviteCopy, KIND_HEADINGS, parseDeclineReason } from "~/members/lib/coffee-chat";
import { DeclineReasonModal } from "~/members/components/CoffeeChatDecline";
import { CoinBadge } from "~/components/alumni-game/CoinBadge";

const heading = (data: unknown) =>
  KIND_HEADINGS[(data as { chat?: { kind?: keyof typeof KIND_HEADINGS } } | undefined)?.chat?.kind ?? "CoffeeChat"];

export const meta: Route.MetaFunction = ({ data }) => [{ title: `${heading(data)} · DALI OS` }];

export const handle = {
  breadcrumbTrail: (data: unknown) => [{ label: heading(data) }],
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;
  const chat = await loadCoffeeChat(params.id, auth.user.sub);
  if (!chat) throw new Response("Not found", { status: 404 });
  return { chat };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) {
    // A "log in as" session is read-only outside staging. Say so here rather
    // than bouncing through /login back to this page with nothing changed.
    if (auth.reason === "impersonated_write") {
      return { error: "You're viewing as this person, which is read-only. They have to answer from their own account." };
    }
    return redirectToLogin(request);
  }
  const form = await request.formData();
  const accept = form.get("answer") === "accept";
  const parsed = accept ? { reason: null } : parseDeclineReason(form.get("reason"));
  if ("error" in parsed) return { error: parsed.error };
  const error = await respondToCoffeeChat(params.id, auth.user.sub, accept, parsed.reason);
  if (error) return error;
  if (!accept) return { ok: true as const };
  const chat = await loadCoffeeChat(params.id, auth.user.sub);
  return { ok: true as const, email: chat?.other.email ?? null };
}

export default function CoffeeChat() {
  const { chat } = useLoaderData<typeof loader>();
  const { pageTitle } = useOsChrome();
  const actionData = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const submit = useSubmit();
  const [declining, setDeclining] = useState(false);
  const firstName = chat.other.name.split(" ")[0];

  const { title, detail } = inviteCopy(chat, chat.other.name);
  const Icon = chat.kind === "ResumeReview" ? FileText : Coffee;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{KIND_HEADINGS[chat.kind]}</PageTitle>
      <article className="flex flex-col gap-4 rounded-os-card bg-card p-5 border border-border">
        <div className="flex items-start gap-3">
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-os-accent-ink/15 text-os-accent-ink">
            <Icon className="size-icon" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
            <p className="mt-1 text-xs text-muted-foreground">{chat.other.detail}</p>
          </div>
        </div>

        {actionData && "error" in actionData && actionData.error && (
          <Notice tone="danger">
            {actionData.error}
          </Notice>
        )}

        {chat.role === "recipient" && chat.status === "Pending" && (
          <div className="flex items-center gap-2">
            <Button onClick={() => submit({ answer: "accept" }, { method: "post" })} disabled={busy}>
              Accept
            </Button>
            <CoinBadge reason={chat.kind === "ResumeReview" ? "resume_review" : "coffee_chat"} />
            <Button variant="secondary" onClick={() => setDeclining(true)} disabled={busy}>
              Decline
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Link to={`/members/${chat.other.id}`} className={buttonClasses(chat.status === "Accepted" ? "primary" : "secondary")}>
            View profile
          </Link>
          {chat.status === "Accepted" && chat.other.email && (
            <a href={`mailto:${chat.other.email}`} className={buttonClasses("secondary")}>
              Email {firstName}
            </a>
          )}
        </div>
      </article>
      <DeclineReasonModal
        open={declining}
        firstName={firstName}
        busy={busy}
        onClose={() => setDeclining(false)}
        onDecline={(reason) => {
          submit({ answer: "decline", reason }, { method: "post" });
          setDeclining(false);
        }}
      />
    </div>
  );
}
