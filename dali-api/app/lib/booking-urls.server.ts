import { getFrontendUrl } from "~/lib/app-env";

type OwnerRef = { id: string; handle: string | null };

export const ownerPath = (o: OwnerRef) => o.handle ?? o.id;
export const linkUrl = (owner: OwnerRef, slug: string) => `${getFrontendUrl()}/book/${ownerPath(owner)}/${slug}`;
export const bookingPageUrl = (hostPath: string, slug: string) => `${getFrontendUrl()}/book/${hostPath}/${slug}`;
export const manageUrlFor = (token: string) => `${getFrontendUrl()}/book/manage/${token}`;
