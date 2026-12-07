import type { DeveloperPanelData } from "~/lib/developer-panel.server";
import { ApiKeysSection } from "./ApiKeysSection";
import { WebhooksSection } from "./WebhooksSection";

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
    <div className="flex flex-col gap-8">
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
