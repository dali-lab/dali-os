const withDomain = (path: string, domainId?: string | null) =>
  domainId ? `${path}?domain=${encodeURIComponent(domainId)}` : path;

export const reviewHref = (applicationId: string, domainId?: string | null) =>
  withDomain(`/hiring/reviewer/application/${applicationId}`, domainId);

export const reviewPriorHref = (applicationId: string, priorId: string, domainId?: string | null) =>
  withDomain(`/hiring/reviewer/application/${applicationId}/prior/${priorId}`, domainId);
