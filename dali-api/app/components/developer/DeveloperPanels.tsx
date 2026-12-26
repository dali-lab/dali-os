import { BookOpen } from "lucide-react";
import { Link } from "react-router";
import type { DeveloperPanelData } from "~/lib/developer-panel.server";
import { ApiKeysSection } from "./ApiKeysSection";
import { WebhooksSection } from "./WebhooksSection";
import { DEVELOPER_DOCS } from "./format";

export function DeveloperPanels({
  panel,
  action,
  keysDescription,
  canWrite,
  writeHint,
  serviceAccountPolicy,
  showWebhooks = true,
}: {
  panel: DeveloperPanelData;
  action: string;
  keysDescription: string;
  canWrite?: boolean;
  writeHint?: string;
  serviceAccountPolicy?: string;
  showWebhooks?: boolean;
}) {
  return (
    <div className="flex max-w-reading flex-col gap-8">
      <Link to={DEVELOPER_DOCS.overview} className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-os-accent-ink hover:underline">
        <BookOpen className="size-icon-sm" aria-hidden /> Developer docs
      </Link>
      <ApiKeysSection
        keys={panel.keys}
        action={action}
        termEndsAt={panel.termEndsAt}
        description={keysDescription}
        limit={panel.limits.keys}
        canWrite={canWrite}
        writeHint={writeHint}
        serviceAccountPolicy={serviceAccountPolicy}
      />
      {showWebhooks && (
        <WebhooksSection
          webhooks={panel.webhooks}
          action={action}
          groups={panel.eventGroups}
          configured={panel.webhooksConfigured}
          limit={panel.limits.webhooks}
        />
      )}
    </div>
  );
}
