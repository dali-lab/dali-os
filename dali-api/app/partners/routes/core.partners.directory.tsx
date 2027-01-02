import { partnerTabHandle } from "~/partners/components/PartnerCrmNav";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { useMemo, useState } from "react";
import { PartnerDirectoryEmpty } from "~/partners/components/PartnerEmptyStates";
import {
  Link,
  redirect,
  useLoaderData,
} from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useRememberedSearch } from "~/hooks/useRememberedSearch";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import type { Route } from "./+types/core.partners.directory";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { createPartnerOrg } from "../lib/partner-org-records.server";
import { isCore } from "~/lib/roles";
import { createPartnerContact } from "~/partners/lib/partner-contact-records.server";
import { classifyPartnerEmail, normalizeEmail } from "../lib/magic-link.server";
import { Building2, CircleDot, Contact, Download, Plus, Shapes, Tag, User, type LucideIcon } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import {
  ColumnFilters,
  useColumnFilters,
  type FilterColumn,
} from "~/projects/components/ColumnFilters";
import { FormDialog } from "~/components/ui/FormDialog";
import { FormField } from "~/components/ui/FormField";
import { PageRowControls } from "~/components/os-page";
import { DirectoryTable } from "../components/PartnerDirectoryTables";
import { DIRECTORY_KIND_OPTIONS, directoryExportHref, directoryRowCells, filterDirectoryRows, directorySortFromParams, writeDirectorySortParams, nextDirectorySort, sortDirectoryRows, type DirectorySortKey } from "../lib/partner-directory";
import { listPartnerDirectoryRows } from "../lib/partner-directory.server";
import {
  PARTNER_ORG_TYPES,
  PARTNER_ORG_TYPE_LABELS,
  PARTNER_RELATIONSHIP_STATUSES,
  PARTNER_RELATIONSHIP_STATUS_LABELS,
} from "../lib/partner-org";

export const handle = { ...partnerTabHandle("/core/partners/directory"), areaSubnav: true };

export const meta: Route.MetaFunction = () => [{ title: "Partner directory · DALI OS" }];

// Search and filters run in the browser; the loader reads no params.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) return redirect("/");

  return { rows: await listPartnerDirectoryRows() };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) {
    return { error: "You don't have permission to do that." };
  }

  const form = await request.formData();
  const intent = (form.get("intent") as string | null) ?? "org-create";

  if (intent === "contact-create") {
    const name = (form.get("name") as string | null)?.trim() ?? "";
    if (!name) return { error: "A name is required." };
    const email = normalizeEmail((form.get("email") as string | null) ?? "");
    if (!email.includes("@")) return { error: "A valid email is required." };
    const title = (form.get("title") as string | null)?.trim() || null;
    const affiliation = (form.get("affiliation") as string | null)?.trim() || null;

    // An email that already belongs to a contact links to that record
    // instead of erroring or creating a duplicate.
    const existing = await prisma.partnerContact.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) return redirect(`/core/partners/contacts/${existing.id}`);

    const contact = await createPartnerContact(
      { name, email, title, affiliation },
      { actorUserId: auth.user.sub, request, via: "directory" },
    );
    return redirect(`/core/partners/contacts/${contact.id}`);
  }

  const name = (form.get("name") as string | null)?.trim() ?? "";
  const isIndividual = form.get("isIndividual") === "on";

  if (!name) return { error: "A name is required." };

  // An individual partner is a person, not an org. Capture their email and set
  // up the contact + membership + primary contact up front (mirrors the
  // promotion path in core.partners.applications.$id) so the detail page
  // renders a person instead of an empty organization.
  if (isIndividual) {
    const email = normalizeEmail((form.get("email") as string | null) ?? "");
    if (!email.includes("@")) {
      return { error: "An email is required for an individual partner." };
    }
    const identity = await classifyPartnerEmail(email);
    if (identity.kind === "member-conflict") {
      return {
        error:
          "That address belongs to a DALI member or Dartmouth account. Partners use a separate work email.",
      };
    }
    const org = await createPartnerOrg(
      { name, isIndividual: true, contact: { email, name }, via: "core" },
      { actorUserId: auth.user.sub, request },
    );
    return redirect(`/core/partners/orgs/${org.id}`);
  }

  const website = (form.get("website") as string | null)?.trim() || null;
  const org = await createPartnerOrg(
    { name, website, isIndividual: false, via: "core" },
    { actorUserId: auth.user.sub, request },
  );
  return redirect(`/core/partners/orgs/${org.id}`);
}

function NewOrgDialog({
  individual,
  onClose,
  orgs,
}: {
  /** true = "New individual partner", false = "New organization". */
  individual: boolean;
  onClose: () => void;
  orgs: { id: string; name: string }[];
}) {
  const [name, setName] = useState("");
  const duplicate = useMemo(() => {
    const q = name.trim().toLowerCase();
    if (!q) return null;
    return orgs.find((o) => o.name.toLowerCase() === q) ?? null;
  }, [name, orgs]);

  return (
    <FormDialog
      title={individual ? "New individual partner" : "New organization"}
      intent="org-create"
      submitLabel="Create"
      onClose={onClose}
    >
      {individual && <input type="hidden" name="isIndividual" value="on" />}
      <FormField
        label="Name"
        name="name"
        autoFocus
        required
        value={name}
        onChange={setName}
        placeholder={individual ? "Full name" : "Organization name"}
      />
      {duplicate && (
        <p className="text-xs text-muted-foreground">
          An organization named “{duplicate.name}” already exists.{" "}
          <Link to={`/core/partners/orgs/${duplicate.id}`} className="text-os-accent-ink hover:underline">
            view it
          </Link>
          .
        </p>
      )}
      {individual ? (
        <FormField label="Email" name="email" type="email" required placeholder="name@example.com" />
      ) : (
        <FormField label="Website" optional name="website" type="url" placeholder="https://" />
      )}
    </FormDialog>
  );
}

function NewContactDialog({ onClose }: { onClose: () => void }) {
  return (
    <FormDialog title="New contact" intent="contact-create" submitLabel="Create" onClose={onClose}>
      <FormField label="Name" name="name" autoFocus required />
      <FormField
        label="Email"
        name="email"
        type="email"
        required
        placeholder="name@example.com"
        hint="An existing contact with this email opens instead of creating a duplicate."
      />
      <FormField label="Title" optional name="title" />
      <FormField label="Affiliation" optional name="affiliation" />
    </FormDialog>
  );
}

const KIND_ICONS: Record<string, LucideIcon> = { Organization: Building2, Individual: User, Person: Contact };

function kindIcon(kind: string) {
  const Icon = KIND_ICONS[kind];
  return Icon && <Icon className="size-icon shrink-0 text-muted-foreground" aria-hidden />;
}

const FILTER_COLUMNS: FilterColumn[] = [
  { key: "kind", label: "Kind", icon: Shapes, order: DIRECTORY_KIND_OPTIONS, optionIcon: kindIcon },
  {
    key: "type",
    label: "Type",
    icon: Tag,
    order: PARTNER_ORG_TYPES,
    optionLabel: (v) => PARTNER_ORG_TYPE_LABELS[v as (typeof PARTNER_ORG_TYPES)[number]] ?? v,
  },
  {
    key: "status",
    label: "Status",
    icon: CircleDot,
    order: PARTNER_RELATIONSHIP_STATUSES,
    optionLabel: (v) =>
      PARTNER_RELATIONSHIP_STATUS_LABELS[v as (typeof PARTNER_RELATIONSHIP_STATUSES)[number]] ?? v,
  },
  { key: "org", label: "Organization", icon: Building2 },
];

type CreateKind = "org" | "individual" | "contact";

function downloadFrom(href: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = "";
  link.click();
}

export default function PartnersDirectory() {
  const { rows } = useLoaderData<typeof loader>();
  const os = useOsChrome();
  const [creating, setCreating] = useState<CreateKind | null>(null);
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const columnFilters = useColumnFilters(FILTER_COLUMNS, [], { inUrl: true });
  const filterRows = useMemo(() => rows.map((r) => ({ cells: directoryRowCells(r) })), [rows]);
  // Opening the directory bare reopens its last search, filters and sort.
  useRememberedSearch("dali:partners:directory:view", { transient: ["settings"] });
  const [searchParams, setSearchParams] = useQueuedSearchParams();
  const sort = directorySortFromParams(searchParams);

  const filtered = useMemo(
    () => sortDirectoryRows(filterDirectoryRows(rows, query, columnFilters.active), sort),
    [rows, query, columnFilters.active, sort],
  );

  const orgs = useMemo(
    () => rows.filter((r) => r.kind !== "person").map((r) => ({ id: r.id, name: r.name })),
    [rows],
  );

  const hasNarrowing = query.trim() !== "" || columnFilters.active.length > 0;
  const onSort = (key: DirectorySortKey) =>
    setSearchParams((prev) => writeDirectorySortParams(prev, nextDirectorySort(sort, key)), {
      replace: true,
      preventScrollReset: true,
    });

  return (
    <div className="flex flex-col gap-4">
      {(creating === "org" || creating === "individual") && (
        <NewOrgDialog individual={creating === "individual"} onClose={() => setCreating(null)} orgs={orgs} />
      )}
      {creating === "contact" && <NewContactDialog onClose={() => setCreating(null)} />}

      <PageBarMenuItems
        items={[
          {
            group: "contents",
            key: "export",
            label: "Export CSV",
            icon: Download,
            keywords: ["download", "spreadsheet"],
            onSelect: () => downloadFrom(directoryExportHref(query, columnFilters.active)),
          },
        ]}
      />

      <PageRowControls
        controls={[
          {
            kind: "menu",
            key: "new",
            label: "New",
            icon: Plus,
            primary: true,
            items: [
              { key: "org", label: "Organization", icon: Building2, onSelect: () => setCreating("org") },
              { key: "individual", label: "Individual partner", icon: User, onSelect: () => setCreating("individual") },
              { key: "contact", label: "Contact", icon: User, onSelect: () => setCreating("contact") },
            ],
          },
        ]}
      />

      <ColumnFilters
        search={{ value: query, onChange: setQuery, placeholder: "Search the directory" }}
        columns={FILTER_COLUMNS}
        rows={filterRows}
        filters={columnFilters.filters}
        onChange={columnFilters.setFilters}
        shownCount={filtered.length}
        noun={["record", "records"]}
      />

      <div className={cn(os.panel, "overflow-hidden")}>
        {filtered.length === 0 ? (
          <PartnerDirectoryEmpty
            filtered={hasNarrowing}
            onClear={() => {
              setQuery("");
              columnFilters.setFilters([]);
            }}
          />
        ) : (
          <DirectoryTable
            rows={filtered}
            sort={sort}
            onSort={onSort}
            resetKey={JSON.stringify([query, columnFilters.active, sort])}
          />
        )}
      </div>
    </div>
  );
}
