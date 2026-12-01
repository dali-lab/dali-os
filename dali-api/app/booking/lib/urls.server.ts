import { getFrontendUrl } from "~/lib/app-env";

export const bookingPageUrl = (hostPath: string, slug: string) => `${getFrontendUrl()}/book/${hostPath}/${slug}`;
export const manageUrlFor = (token: string) => `${getFrontendUrl()}/book/manage/${token}`;
