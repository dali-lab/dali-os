import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { KeyRound, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { ROWS_CLASS, Table } from "~/components/ui/Table";
import { useDialog } from "~/components/ui/dialog";
import { Menu } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { relativeTime } from "~/lib/relative-time";
import type { KeyRowDTO } from "~/lib/developer-panel.server";
import { CopyKeyDialog } from "./CopyKeyDialog";
import { CreateKeyDialog } from "./CreateKeyDialog";
import { DeveloperSection } from "./DeveloperSection";
import { expiryNote, shortDate } from "./format";

function KeyRow({ keyRow, action }: { keyRow: KeyRowDTO; action: string }) {
  const fetcher = useFetcher<{ revoked?: true; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const timeZone = useUserTimeZone();
  const expired = keyRow.status === "expired";
  const expiry = keyRow.expiresAt ? expiryNote(keyRow.expiresAt, timeZone) : { text: "Never expires", soon: false };
  const access = keyRow.access === "write" ? "Read and write" : "Read only";
  const lastUsed = keyRow.lastUsedAt ? `last used ${relativeTime(keyRow.lastUsedAt)}` : "never used";
  const result = fetcher.data;

  useEffect(() => {
    if (result?.revoked) toast.success("Key revoked");
    else if (result?.error) toast.error(result.error);
  }, [result, toast]);

  const revoke = async () => {
    const yes = await dialog.confirm({
      title: `Revoke ${keyRow.name}?`,
      description: `Anything using this key stops working right away. ${
        keyRow.lastUsedAt ? `It was last used ${relativeTime(keyRow.lastUsedAt)}.` : "It has never been used."
      }`,
      confirmLabel: "Revoke",
      tone: "destructive",
    });
    if (yes) fetcher.submit({ intent: "revoke-key", keyId: keyRow.id }, { method: "post", action });
  };

  return (
    <tr>
      <td>
        <span className="flex items-start gap-3">
          <KeyRound className="mt-0.5 size-icon shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0">
            <span className="block break-words">{keyRow.name}</span>
            <span className="block text-xs text-muted-foreground">
              <code className="font-mono">{keyRow.prefix}…</code>
              {`, created ${shortDate(keyRow.createdAt, timeZone)}`}
            </span>
            <span className="block text-xs text-muted-foreground sm:hidden">
              {access}, {lastUsed}
            </span>
            {expired && keyRow.expiresAt ? (
              <span className="block text-xs text-destructive">Expired {shortDate(keyRow.expiresAt, timeZone)}</span>
            ) : (
              <span className={cn("block text-xs", expiry.soon ? "text-os-amber" : "text-muted-foreground")}>{expiry.text}</span>
            )}
          </span>
        </span>
      </td>
      <td className="whitespace-nowrap text-muted-foreground max-sm:hidden">{access}</td>
      <td className="whitespace-nowrap text-muted-foreground max-sm:hidden">
        {keyRow.lastUsedAt ? relativeTime(keyRow.lastUsedAt) : "Never used"}
      </td>
      <td className="w-px text-right">
        {!expired && (
          <Menu
            align="right"
            trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${keyRow.name}`} disabled={fetcher.state !== "idle"} />}
          >
            <Menu.Item destructive onSelect={() => void revoke()}>
              Revoke
            </Menu.Item>
          </Menu>
        )}
      </td>
    </tr>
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
  const limitNote = `At most ${limit} keys can be active at once. Revoke one to create another.`;
  const [creating, setCreating] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);

  return (
    <DeveloperSection
      id="api-keys"
      title="API keys"
      description={description}
      actions={
        <Button variant="secondary" size="sm" onClick={() => setCreating(true)} disabledReason={atLimit && limitNote}>
          <Plus className="size-icon-sm" aria-hidden /> New key
        </Button>
      }
    >
      {keys.length === 0 ? (
        <p className={cn(ROWS_CLASS, "px-5 py-4 text-sm text-muted-foreground")}>No API keys yet. Scripts and bots you set up use a key to reach DALI OS.</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Name</th>
              <th className="max-sm:hidden">Can</th>
              <th className="max-sm:hidden">Last used</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <KeyRow key={k.id} keyRow={k} action={action} />
            ))}
          </tbody>
        </Table>
      )}
      {atLimit && <p className="text-xs text-os-muted">{limitNote}</p>}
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
    </DeveloperSection>
  );
}
