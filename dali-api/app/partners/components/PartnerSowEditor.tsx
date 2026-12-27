import type { ReactNode } from "react";
import { DocEditor } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { sowDocumentName } from "~/partners/lib/partner-sow-doc";

export function PartnerSowEditor({
  applicationId,
  collabToken,
  userName,
  userId,
  above,
  className,
  editable = true,
}: {
  applicationId: string;
  collabToken: string | null;
  userName: string;
  userId: string;
  /** Rendered inside the presence provider, so it can hold a PresenceBar. */
  above?: ReactNode;
  className?: string;
  editable?: boolean;
}) {
  if (!collabToken) {
    return <p className="text-sm italic text-muted-foreground">Sign in again to view the statement of work.</p>;
  }
  return (
    <PresenceProvider pageId={`partnersow:${applicationId}`} token={collabToken} userName={userName}>
      {above}
      <DocEditor
        features="sow"
        editable={editable}
        placeholder="No content yet."
        className={className}
        collab={{ documentName: sowDocumentName(applicationId), token: collabToken, userName, userId }}
      />
    </PresenceProvider>
  );
}
