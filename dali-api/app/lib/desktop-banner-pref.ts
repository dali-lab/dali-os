import { isMobileUserAgent } from "~/lib/device";

const COOKIE = "dali_desktop_banner";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Whether the page is sent with the desktop app banner in it, so nothing moves once it loads. */
export function showsDesktopBanner(request: Request): boolean {
  const off = (request.headers.get("cookie") ?? "").split(";").some((part) => part.trim() === `${COOKIE}=0`);
  return !off && !isMobileUserAgent(request.headers.get("user-agent") ?? "");
}

export function turnOffDesktopBanner(): void {
  try {
    document.cookie = `${COOKIE}=0; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax`;
  } catch {
    // cookies blocked: the banner comes back on the next visit
  }
}
