import { ROWS_CLASS } from "~/components/ui/Table";
import { PageTitle } from "~/components/PageTitle";
import { Link, useLoaderData } from "react-router";
import { FileSignature } from "lucide-react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useOsChrome } from "~/components/os-chrome";
import type { Route } from "./+types/sign._index";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { listOutstandingBindings } from "~/signing/lib/state.server";

export const meta: Route.MetaFunction = () => [{ title: "Documents to sign · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const outstanding = await listOutstandingBindings(auth.user.sub);
  return { outstanding };
}

export default function SignInboxPage() {
  const { outstanding } = useLoaderData<typeof loader>();
  const chrome = useOsChrome();

  return (
    <div className="max-w-2xl mx-auto py-10 space-y-6">
      <PageTitle hidden>Documents to sign</PageTitle>

      {outstanding.length === 0 ? (
        <EmptyState art="signed-page" title="You're all caught up">Agreements waiting for your signature show up here.</EmptyState>
      ) : (
        <ul className={ROWS_CLASS}>
          {outstanding.map((o) => (
            <li key={`${o.bindingId}:${o.role}`} className="border-t border-border first:border-t-0">
              <Link
                to={`/sign/${o.bindingId}`}
                className={`flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-os-hover`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="p-2 bg-os-accent-ink/10 text-os-accent-ink rounded-lg shrink-0">
                    <FileSignature className="size-icon-lg" />
                  </span>
                  <span className="truncate text-sm font-semibold text-foreground">{o.documentName}</span>
                </span>
                <span className="text-sm font-medium text-os-accent-ink shrink-0">
                  {o.role === "mentee" ? "Countersign →" : "Review and sign →"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
