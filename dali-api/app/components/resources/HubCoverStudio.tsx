import { useState } from "react";
import { CoverStudio } from "~/components/cover/CoverStudio";
import { buildCoverUrl, parseCover } from "~/components/cover/CoverPattern";
import { Select, type SelectOption } from "~/components/ui/floating";
import { FormField } from "~/components/ui/FormField";
import { LAB_WIDE_HUB } from "~/resources/lib/hubs";
import { HubCard } from "./HubCard";

export const NO_DOMAIN_COPY = "No domain is available. Each domain has one hub, and you can only add one for a domain you lead.";

export const HUB_DESCRIPTION_MAX = 280;

export const hubDescription = (value: FormDataEntryValue | null) =>
  String(value ?? "").replace(/\s+/g, " ").trim().slice(0, HUB_DESCRIPTION_MAX);

export type HubStudioValues = { title: string; description: string; cover: string; domainId?: string };

export const HUB_EXISTS = "That domain already has a hub.";

export const hubDomainSelectOptions = (domains: { id: string; name: string; taken: boolean }[]): SelectOption[] =>
  domains.map((d) => ({
    value: d.id,
    label: d.name,
    disabled: d.taken,
    description: d.id === LAB_WIDE_HUB ? "For the whole lab" : d.taken ? "Has a hub" : undefined,
  }));

export const normalizeCover = (cover: string) => {
  const parsed = parseCover(cover);
  return parsed ? buildCoverUrl(parsed.id, parsed.card) : cover;
};

export function HubCoverStudio({
  busy,
  heading,
  submitLabel,
  initialTitle,
  initialDescription = "",
  initialCover,
  onClose,
  onSubmit,
  uploadImage,
  domainOptions,
  initialDomainId,
  serverError,
}: {
  busy: boolean;
  heading: string;
  submitLabel: string;
  initialTitle: string;
  initialDescription?: string;
  initialCover: string | null;
  onClose: () => void;
  onSubmit: (values: HubStudioValues) => void;
  uploadImage?: (file: File) => Promise<string>;
  domainOptions?: SelectOption[];
  initialDomainId?: string;
  serverError?: string | null;
}) {
  const firstFree = domainOptions?.find((o) => !o.disabled)?.value ?? "";
  const [domainId, setDomainId] = useState(initialDomainId ?? firstFree);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const needsDomain = !!domainOptions && !domainId;

  return (
    <CoverStudio
      busy={busy}
      heading={heading}
      subtitle="Pick a style and name your hub."
      submitLabel={submitLabel}
      initialCover={initialCover}
      onClose={onClose}
      uploadImage={uploadImage}
      serverError={serverError}
      submitDisabled={needsDomain}
      onSubmit={(cover) =>
        onSubmit({ title, description, cover: normalizeCover(cover), domainId: domainOptions ? domainId : undefined })
      }
      preview={(cover) =>
        parseCover(cover) ? (
          <HubCard cover={cover} title={title.trim() || "Untitled hub"} description={description.trim()} />
        ) : cover ? (
          <img src={cover} alt="" className="aspect-[8/3] w-full object-cover" />
        ) : (
          <div className="aspect-[8/3] w-full bg-os-well" />
        )
      }
    >
      <div className="os-form mt-4 flex flex-col gap-4">
        <FormField label="Title" autoFocus value={title} maxLength={120} placeholder="e.g. Design" onChange={setTitle} />
        <FormField
          label="Description (optional)"
          multiline
          rows={2}
          value={description}
          maxLength={HUB_DESCRIPTION_MAX}
          placeholder="What members find in this hub"
          onChange={setDescription}
        />
      </div>
      {domainOptions && (
        <div className="mt-4 flex flex-col gap-1.5 text-sm text-os-grey">
          Domain
          {firstFree ? (
            <Select value={domainId} options={domainOptions} onChange={setDomainId} ariaLabel="Domain" placeholder="Pick a domain" />
          ) : (
            <p className="text-foreground">{NO_DOMAIN_COPY}</p>
          )}
        </div>
      )}
    </CoverStudio>
  );
}
