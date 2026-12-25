import { buttonClasses } from "~/components/ui/Button";
import { useState } from "react";
import { Form, Link } from "react-router";
import { Menu, Select } from "~/components/ui/floating";
import {
  CalendarX,
  ChevronRight,
  ChevronDown,
  Unlink,
  MoreHorizontal,
  ExternalLink,
  Mail,
} from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { OS_DETAIL_CARD } from "~/components/os-page";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { Tooltip } from "~/components/ui/floating";
import { formatDateShort } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { Avatar } from "~/components/ui/Avatar";
import { type LoaderData } from "~/projects/components/detail/types";

// Per-contact "⋯" menu in the os Partners view: email the person, or (Core)
// jump to their organization in the CRM.
function PartnerContactMenu({
  name,
  email,
  orgId,
  canManage,
}: {
  name: string;
  email: string | null;
  orgId: string;
  canManage: boolean;
}) {
  if (!email && !canManage) return null;
  return (
    <Menu
      align="right"
      ariaLabel={`Actions for ${name}`}
      trigger={
        <button type="button" aria-label={`Actions for ${name}`} className="os-icon-btn shrink-0">
          <MoreHorizontal className="size-icon" aria-hidden />
        </button>
      }
    >
      {email && (
        <Menu.Item icon={<Mail aria-hidden />} onSelect={() => window.location.assign(`mailto:${email}`)}>
          Email
        </Menu.Item>
      )}
      {canManage && (
        <Menu.LinkItem to={`/core/partners/orgs/${orgId}`} icon={<ExternalLink aria-hidden />}>
          View organization
        </Menu.LinkItem>
      )}
    </Menu>
  );
}

// The os Partners view: the people (contacts across the linked orgs) up front,
// with org lifecycle management (end / unlink) folded behind a Core-only
// "Organizations" disclosure so the capability isn't lost.
function PartnersContactsOs({
  partners,
  canManage,
  tz,
  confirmSubmit,
}: {
  partners: LoaderData["project"]["partners"];
  canManage: boolean;
  tz: string;
  confirmSubmit: ReturnType<typeof useConfirmSubmit>;
}) {
  const [showOrgs, setShowOrgs] = useState(false);
  const contacts = partners
    .filter((p) => !p.endedAt)
    .flatMap((p) =>
      p.org.contacts.map((c) => ({ ...c, orgId: p.org.id, orgName: p.org.name })),
    );

  return (
    // The design's partner directory: one surface, a row per contact. The
    // section around it carries no border of its own, so this is where the
    // list gets its ground.
    <div className={OS_DETAIL_CARD}>
      {contacts.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No partner contacts yet.</p>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          {contacts.map((c) => (
            <div key={c.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={c.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">{c.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {c.displayRole ?? "Partner contact"}
                </div>
              </div>
              <PartnerContactMenu
                name={c.name}
                email={c.email}
                orgId={c.orgId}
                canManage={canManage}
              />
            </div>
          ))}
        </div>
      )}

      {canManage && partners.length > 0 && (
        <div className="border-t border-border pt-1 pb-1">
          <button
            type="button"
            onClick={() => setShowOrgs((v) => !v)}
            aria-expanded={showOrgs}
            className="flex w-full items-center gap-1.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground touch:min-h-[40px]"
          >
            {showOrgs ? (
              <ChevronDown className="size-icon-sm" />
            ) : (
              <ChevronRight className="size-icon-sm" />
            )}
            Organizations ({partners.length})
          </button>
          {showOrgs && (
            <div className="flex flex-col divide-y divide-border">
              {partners.map((p) => (
                <div key={p.id} className="flex items-center gap-2 py-2">
                  <Link
                    to={`/core/partners/orgs/${p.org.id}`}
                    className="min-w-0 flex-1 truncate text-sm text-foreground hover:underline"
                  >
                    {p.org.name}
                  </Link>
                  {p.endedAt ? (
                    <span className="text-xs px-1.5 py-0.5 rounded-md border border-border bg-muted/50 text-muted-foreground">
                      Ended {formatDateShort(p.endedAt, tz)}
                    </span>
                  ) : p.startedAt ? (
                    <span className="text-xs text-muted-foreground">
                      since {formatDateShort(p.startedAt, tz)}
                    </span>
                  ) : null}
                  {!p.endedAt && (
                    <Form
                      method="post"
                      onSubmit={confirmSubmit({
                        title: `End the partnership with ${p.org.name}?`,
                        description:
                          "The record and its dates are kept — this only marks the partnership as ended today.",
                        confirmLabel: "End partnership",
                        tone: "destructive",
                      })}
                    >
                      <input type="hidden" name="intent" value="partner-end" />
                      <input type="hidden" name="projectPartnerId" value={p.id} />
                      <Tooltip content="End partnership (keeps the record)">
                        <button
                          type="submit"
                          aria-label="End partnership"
                          className="inline-flex items-center justify-center p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/40 flex-shrink-0"
                        >
                          <CalendarX className="size-icon-sm" />
                        </button>
                      </Tooltip>
                    </Form>
                  )}
                  <Form
                    method="post"
                    onSubmit={confirmSubmit({
                      title: `Unlink ${p.org.name}?`,
                      description:
                        'This erases the partnership record entirely — use "End partnership" instead to keep the history.',
                      confirmLabel: "Unlink",
                      tone: "destructive",
                    })}
                  >
                    <input type="hidden" name="intent" value="partner-unlink" />
                    <input type="hidden" name="projectPartnerId" value={p.id} />
                    <Tooltip content="Unlink organization (erases the record)">
                      <button
                        type="submit"
                        aria-label="Unlink organization"
                        className="inline-flex items-center justify-center p-1.5 rounded-md text-destructive hover:bg-destructive/10 flex-shrink-0"
                      >
                        <Unlink className="size-icon-sm" />
                      </button>
                    </Tooltip>
                  </Form>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
export function PartnersSection({
  partners,
  linkablePartnerOrgs,
  canManage,
}: {
  partners: LoaderData["project"]["partners"];
  linkablePartnerOrgs: LoaderData["linkablePartnerOrgs"];
  canManage: boolean;
}) {
  const confirmSubmit = useConfirmSubmit();
  const [linking, setLinking] = useState(false);
  const tz = useUserTimeZone();
  const { sectionShell, sectionTitle } = useOsChrome();

  return (
    <section className={sectionShell}>
      <div className="flex items-center justify-between">
        <h2 className={sectionTitle}>
          Partners
        </h2>
        {canManage && linkablePartnerOrgs.length > 0 && (
          <button
            type="button"
            onClick={() => setLinking((v) => !v)}
            className="text-xs font-medium text-os-accent-ink hover:underline touch:inline-flex touch:min-h-[40px] touch:items-center"
          >
            + Link organization
          </button>
        )}
      </div>

      {linking && canManage && (
        <Form method="post" className="flex flex-wrap items-end gap-3 bg-muted/20 rounded-lg p-3">
          <input type="hidden" name="intent" value="partner-link" />
          <Select
            name="partnerOrgId"
            required
            placeholder="Select an organization…"
            options={[
              { value: "", label: "Select an organization…" },
              ...linkablePartnerOrgs.map((o) => ({ value: o.id, label: o.name })),
            ]}
            buttonClassName="flex-1 min-w-[220px]"
          />
          <button
            type="submit"
            className={buttonClasses("primary")}
          >
            Link
          </button>
        </Form>
      )}

      <PartnersContactsOs
        partners={partners}
        canManage={canManage}
        tz={tz}
        confirmSubmit={confirmSubmit}
      />
    </section>
  );
}
