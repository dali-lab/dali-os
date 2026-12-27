import type { MouseEvent, ReactNode } from "react";
import { useNavigate } from "react-router";
import { PageMentionHrefContext } from "~/components/doc/schema/mention";
import { docIdFromHref, hubDocPath } from "~/resources/lib/hub-doc-links";

export function HubDocLinkScope({
  hubId,
  docIds,
  editing = false,
  children,
}: {
  hubId: string;
  docIds: readonly string[];
  editing?: boolean;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const inHub = (id: string) => docIds.includes(id);

  function onClickCapture(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || e.shiftKey || e.altKey) return;
    const anchor = (e.target as Element).closest("a[href]");
    const modified = e.metaKey || e.ctrlKey;
    const cardLink = !!anchor?.closest('[data-content-type="component"]');
    if (cardLink ? modified : editing !== modified) return;
    const id = anchor ? docIdFromHref(anchor.getAttribute("href")) : null;
    if (!id || !inHub(id)) return;
    e.preventDefault();
    e.stopPropagation();
    void navigate(hubDocPath(hubId, id));
  }

  return (
    <PageMentionHrefContext.Provider value={(id) => (inHub(id) ? hubDocPath(hubId, id) : `/documents/${id}`)}>
      <div onClickCapture={onClickCapture}>{children}</div>
    </PageMentionHrefContext.Provider>
  );
}
