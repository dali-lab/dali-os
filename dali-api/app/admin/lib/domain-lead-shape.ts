export const DOMAIN_LEAD_USER_SELECT = { id: true, firstName: true, lastName: true, daliEmail: true } as const;

export const DOMAIN_LEAD_INCLUDE = {
  user: { select: DOMAIN_LEAD_USER_SELECT },
  domain: true,
  term: true,
} as const;
