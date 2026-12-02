export type ContractSigner = {
  contactId: string;
  name: string;
  email: string;
  userId: string | null;
};

type SignerContact = { id: string; name: string; email: string; userId: string | null };

export const CONTRACT_SIGNER_SELECT = {
  applicantContact: { select: { id: true, name: true, email: true, userId: true } },
  partnerOrg: {
    select: {
      primaryContactId: true,
      memberships: {
        where: { endedAt: null },
        select: { id: true, contact: { select: { id: true, name: true, email: true, userId: true } } },
      },
    },
  },
} as const;

export type ContractSignerSource = {
  applicantContact: SignerContact | null;
  partnerOrg: {
    primaryContactId: string | null;
    memberships: { id: string; contact: SignerContact }[];
  } | null;
};

const toSigner = (c: SignerContact): ContractSigner => ({
  contactId: c.id,
  name: c.name,
  email: c.email,
  userId: c.userId,
});

export function pickContractSigner(source: ContractSignerSource): ContractSigner | null {
  const org = source.partnerOrg;
  if (org?.primaryContactId) {
    const primary = org.memberships.find((m) => m.id === org.primaryContactId);
    if (primary) return toSigner(primary.contact);
  }
  return source.applicantContact ? toSigner(source.applicantContact) : null;
}
