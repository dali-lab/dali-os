import type { PartnerOrgType } from "~/generated/prisma/enums";
import { Pill } from "~/components/ui/Pill";
import type { StatusMeaning } from "~/lib/status-meaning";
import {
  PARTNER_ORG_TYPE_LABELS,
  PARTNER_RELATIONSHIP_STATUS_LABELS,
  type PartnerRelationshipStatus,
} from "../../lib/partner-org";
import {
  PARTNER_STAGE_LABELS,
  type PartnerStage,
} from "../../lib/partner-application";
import { STAGE_TONE } from "../../lib/partner-home";

export const PARTNER_STATUS_MEANING: Record<PartnerRelationshipStatus, StatusMeaning> = {
  Active: "active",
  Prospect: "queued",
  Dormant: "waiting",
  Past: "unset",
};

export function OrgStatusPill({ status }: { status: PartnerRelationshipStatus }) {
  return <Pill dot={PARTNER_STATUS_MEANING[status]}>{PARTNER_RELATIONSHIP_STATUS_LABELS[status]}</Pill>;
}

export function OrgTypePill({ type }: { type: PartnerOrgType | null }) {
  return type && <Pill>{PARTNER_ORG_TYPE_LABELS[type]}</Pill>;
}

export function PartnerStagePill({ stage }: { stage: PartnerStage }) {
  return <Pill dot={STAGE_TONE[stage]}>{PARTNER_STAGE_LABELS[stage]}</Pill>;
}
