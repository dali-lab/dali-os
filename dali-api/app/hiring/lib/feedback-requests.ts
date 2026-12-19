export type FeedbackRequestRow = {
  id: string;
  domainApplicationId: string;
  applicantName: string;
  applicantEmail: string | null;
  domainId: string;
  domainName: string;
  requestedAt: string;
  answeredAt: string | null;
  answeredByName: string | null;
};
