export const PERSONAL_EXPIRY_CHOICES = ["30d", "90d", "term"] as const;
export const SERVICE_EXPIRY_CHOICES = ["30d", "90d", "term", "1y", "never"] as const;
export type KeyExpiryChoice = (typeof SERVICE_EXPIRY_CHOICES)[number];

export function defaultExpiryChoice(serviceAccountPolicy?: string): KeyExpiryChoice {
  if (!serviceAccountPolicy) return "90d";
  return serviceAccountPolicy === "public_site" ? "never" : "term";
}
