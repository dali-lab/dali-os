import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";
import { KeyRound, Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { SettingsIconTile, SettingsSection, settingsList } from "~/components/settings/SettingsSection";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { relativeTime } from "~/lib/relative-time";
import type { KeyRowDTO } from "~/lib/developer-panel.server";
import { CopyKeyDialog } from "./CopyKeyDialog";
import { CreateKeyDialog } from "./CreateKeyDialog";
import { DEVELOPER_DOCS, expiryNote, shortDate } from "./format";

export function EmptyCard({ title, children }: { title: string; children: string }) {
  return (
    <div className="rounded-os-card bg-card px-6 py-9 text-center border border-border">
      <p className="font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-os-muted">{children}</p>
    </div>
  );
}

function KeyRow({ keyRow, action }: { keyRow: KeyRowDTO; action: string }) {
  const fetcher = useFetcher<{ revoked?: true; error?: string }>();
  const confirmSubmit = useConfirmSubmit();
  const toast = useToast();
  const timeZone = useUserTimeZone();
  const expired = keyRow.status === "expired";
  const expiry = keyRow.expiresAt ? expiryNote(keyRow.expiresAt, timeZone) : { text: "Never expires", soon: false };
  const result = fetcher.data;

  useEffect(() => {
    if (result?.revoked) toast.success("Key revoked");
    else if (result?.error) toast.error(result.error);
  }, [result, toast]);

  return (
    <li className="flex items-start gap-4 px-6 py-4">
      <SettingsIconTile accent>
        <KeyRound className="size-icon" />
      </SettingsIconTile>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="font-semibold text-foreground">{keyRow.name}</span>
          <code className="font-mono text-xs text-os-muted">{keyRow.prefix}…</code>
        </p>
        <div className="mt-1.5">
          {keyRow.access === "write" ? (
            <Pill dot="waiting">
              Read and write
            </Pill>
          ) : (
            <Pill>Read</Pill>
          )}
        </div>
        <p className="mt-2 text-xs text-os-muted">
          Created {shortDate(keyRow.createdAt, timeZone)} ·{" "}
          {keyRow.lastUsedAt ? `Last used ${relativeTime(keyRow.lastUsedAt)}` : "Never used"} ·{" "}
          {expired && keyRow.expiresAt ? (
            <span className="font-semibold text-destructive">Expired {shortDate(keyRow.expiresAt, timeZone)}</span>
          ) : (
            <span className={expiry.soon ? "font-semibold text-os-amber" : undefined}>{expiry.text}</span>
          )}
        </p>
      </div>
      {!expired && (
        <fetcher.Form
          method="post"
          action={action}
          onSubmit={confirmSubmit({
            title: `Revoke ${keyRow.name}?`,
            description: `Anything using this key stops working right away. ${
              keyRow.lastUsedAt ? `It was last used ${relativeTime(keyRow.lastUsedAt)}.` : "It has never been used."
            }`,
            confirmLabel: "Revoke",
            tone: "destructive",
          })}
        >
          <input type="hidden" name="intent" value="revoke-key" />
          <input type="hidden" name="keyId" value={keyRow.id} />
          <Button type="submit" variant="secondary" tone="danger" size="sm" pending={fetcher.state !== "idle"}>
            Revoke
          </Button>
        </fetcher.Form>
      )}
    </li>
  );
}

export function ApiKeysSection({
  keys,
  action,
  termEndsAt,
  canWrite = true,
  writeHint,
  serviceAccountPolicy,
  description,
  limit,
}: {
  keys: KeyRowDTO[];
  action: string;
  termEndsAt: string | null;
  canWrite?: boolean;
  writeHint?: string;
  serviceAccountPolicy?: string;
  description: string;
  limit: number;
}) {
  const atLimit = keys.filter((k) => k.status === "active").length >= limit;
  const [creating, setCreating] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);

  return (
    <SettingsSection
      id="api-keys"
      title="API keys"
      description={description}
      action={
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="secondary" onClick={() => setCreating(true)} disabled={atLimit}>
            <Plus className="size-icon" aria-hidden />
            Create key
          </Button>
          <Link to={DEVELOPER_DOCS.apiKeys} className="text-sm text-os-accent-ink hover:text-os-accent-hover">
            Developer docs
          </Link>
        </div>
      }
    >
      {keys.length === 0 ? (
        <EmptyCard title="No API keys">Scripts and bots you set up use a key to reach DALI OS.</EmptyCard>
      ) : (
        <ul className={settingsList}>
          {keys.map((k) => (
            <KeyRow key={k.id} keyRow={k} action={action} />
          ))}
        </ul>
      )}
      {atLimit && <p className="mt-2 text-xs text-os-muted">At most {limit} keys can be active at once. Revoke one to create another.</p>}
      {creating && (
        <CreateKeyDialog
          action={action}
          termEndsAt={termEndsAt}
          canWrite={canWrite}
          writeHint={writeHint}
          serviceAccountPolicy={serviceAccountPolicy}
          onClose={() => setCreating(false)}
          onCreated={(raw) => {
            setCreating(false);
            setRawKey(raw);
          }}
        />
      )}
      {rawKey && <CopyKeyDialog raw={rawKey} onClose={() => setRawKey(null)} />}
    </SettingsSection>
  );
}
