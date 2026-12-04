import { ExternalLink } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import type { AccessPerson, FlyAccess, NeonAccess, TeamAccess, VaultAccess } from "~/lib/infra/infra-access";
import { useInfraAction } from "./useInfraAction";

export function namesLine(people: AccessPerson[], tail: { one: string; many: string }): string {
  if (people.length === 0) return "";
  const names = people.map((p) => p.name);
  const head =
    names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return `${head} ${names.length === 1 ? tail.one : tail.many}`;
}

function Count({ have, of }: { have: number | null; of: number }) {
  if (have == null) return <span className="text-os-grey">Unknown</span>;
  return <span className={have === of ? "font-medium text-os-green" : "font-medium text-os-amber"}>{have} of {of}</span>;
}

const row = "grid grid-cols-[6rem_5rem_1fr_auto] items-center gap-3 border-t border-os-container py-3 first:border-t-0";
const ext = "inline-flex items-center gap-1";

function NeonRow({ a, hasFly }: { a: NeonAccess; hasFly: boolean }) {
  return (
    <div className={row}>
      <span className="font-semibold text-foreground">Neon</span>
      <Count have={a.have} of={a.of} />
      <span className="text-os-grey">Added from staffing{hasFly ? "" : " · no Fly app yet"}</span>
      <span />
    </div>
  );
}

function FlyRow({ a }: { a: FlyAccess }) {
  const toast = useToast();
  const emails = a.missing.flatMap((p) => (p.email ? [p.email] : []));
  async function copy() {
    try {
      await navigator.clipboard.writeText(emails.join(", "));
      toast.success(emails.length === 1 ? "Copied 1 email" : `Copied ${emails.length} emails`);
    } catch {
      toast.error("The emails couldn't be copied.");
    }
  }
  return (
    <div className={row}>
      <span className="font-semibold text-foreground">Fly</span>
      <Count have={a.have} of={a.of} />
      <span className="text-os-grey">
        {a.have == null ? (
          "Org members couldn't be read"
        ) : a.missing.length > 0 ? (
          <>
            <span className="text-os-amber">{namesLine(a.missing, { one: "isn't", many: "aren't" })}</span> in the Fly org
          </>
        ) : (
          "Everyone is in the Fly org"
        )}
      </span>
      <span className="flex gap-2">
        {emails.length > 0 && (
          <Button variant="secondary" size="sm" onClick={copy}>
            Copy email
          </Button>
        )}
        {a.missing.length > 0 && (
          <a href={`https://fly.io/dashboard/${encodeURIComponent(a.orgSlug)}/members`} target="_blank" rel="noreferrer" className={buttonClasses("primary", "sm")}>
            Invite in Fly <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </span>
    </div>
  );
}

function VaultRow({ a, groupUrl, onManage, projectId }: { a: VaultAccess; groupUrl: string | null; onManage: () => void; projectId: string }) {
  const { run, busy } = useInfraAction();
  const add = () =>
    run({ intent: "vault.sync", projectId }, (r) => {
      const added = Number(r.added ?? 0);
      return added === 1 ? "Added 1 person to the group" : `Added ${added} people to the group`;
    });
  const gaps = [
    namesLine(a.notInGroup, { one: "isn't in the group", many: "aren't in the group" }),
    namesLine(a.notConfirmed, { one: "isn't confirmed yet", many: "aren't confirmed yet" }),
  ].filter(Boolean);
  return (
    <div className={row}>
      <span className="font-semibold text-foreground">Vaultwarden</span>
      <Count have={a.have} of={a.of} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={gaps.length ? "text-os-amber" : "text-os-grey"}>{gaps.length ? gaps.join(" · ") : "Everyone has access"}</span>
        <span className="text-xs text-os-grey">
          Group "{a.group.name}" · {a.group.collections} {a.group.collections === 1 ? "collection" : "collections"}, {a.group.items} items
          {groupUrl && (
            <>
              {" · "}
              <a href={groupUrl} target="_blank" rel="noreferrer" className={`${ext} text-os-accent hover:underline`}>
                Open in Vaultwarden <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </>
          )}
        </span>
      </span>
      <span className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={onManage}>
          Manage
        </Button>
        {a.notInGroup.length > 0 && (
          <Button size="sm" onClick={add} disabled={busy}>
            Add to group
          </Button>
        )}
      </span>
    </div>
  );
}

export function TeamAccessStrip({
  access,
  projectId,
  groupUrl,
  hasFly,
  onManage,
}: {
  access: TeamAccess;
  projectId: string;
  groupUrl: string | null;
  hasFly: boolean;
  onManage: () => void;
}) {
  if (!access.neon && !access.fly && !access.vault) return null;
  return (
    <section aria-label="Team access" className="rounded-os-card bg-os-card px-5 py-4 text-sm">
      <h2 className="mb-2 font-medium text-foreground">Team access</h2>
      {access.neon && <NeonRow a={access.neon} hasFly={hasFly} />}
      {access.fly && <FlyRow a={access.fly} />}
      {access.vault && <VaultRow a={access.vault} groupUrl={groupUrl} onManage={onManage} projectId={projectId} />}
    </section>
  );
}
