import { expect, it } from "vitest";
import { showsDesktopBanner } from "~/lib/desktop-banner-pref";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148";
const shows = (ua: string, cookie = "") => showsDesktopBanner(new Request("https://dali.test/", { headers: { "user-agent": ua, cookie } }));

it("is sent to a computer until it is turned off", () => {
  expect(shows(MAC)).toBe(true);
  expect(shows(MAC, "theme=dark; dali_desktop_banner=0")).toBe(false);
});

it("is never sent to a phone", () => {
  expect(shows(IPHONE)).toBe(false);
});
