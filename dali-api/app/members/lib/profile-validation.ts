export type Checked = { ok: true; value: string } | { ok: false; error: string };

export const GITHUB_USERNAME_HINT =
  "Use your GitHub username, like octocat: letters, numbers and single hyphens, up to 39 characters.";
export const PERSONAL_EMAIL_HINT =
  "Use a personal email you'll keep after Dartmouth, like name@gmail.com.";
export const PHONE_HINT = "Use a phone number with its area code, like 603-555-0123.";
export const NETID_HINT = "Use your Dartmouth NetID, like f00abcd, not your student ID number or email.";
export const PERSONAL_SITE_HINT = "Use a full web address, like https://your-site.com.";
const LINKEDIN_HANDLE_RE = /^[A-Za-z0-9\-_%\u00C0-\u024F]{3,100}$/;

export function normalizeLinkedinUrl(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return "";
  const match = /^(?:(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/)([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(text);
  const handle = match ? match[1] : text.includes("/") || text.includes(".") || text.includes(" ") ? null : text.replace(/^@/, "");
  if (!handle || !LINKEDIN_HANDLE_RE.test(handle)) return null;
  return `https://www.linkedin.com/in/${handle}/`;
}

export const LINKEDIN_SHAPE_HINT = "Use a LinkedIn profile link like linkedin.com/in/your-name.";

const ok = (value: string): Checked => ({ ok: true, value });
const fail = (error: string): Checked => ({ ok: false, error });

const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GITHUB_URL_RE = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)\/?(?:[?#].*)?$/i;

export function checkGithubUsername(raw: string): Checked {
  const text = raw.trim();
  if (text === "") return ok("");
  const login = (GITHUB_URL_RE.exec(text)?.[1] ?? text).replace(/^@/, "");
  return GITHUB_LOGIN_RE.test(login) ? ok(login) : fail(GITHUB_USERNAME_HINT);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
const SCHOOL_DOMAIN_RE = /(?:^|\.)dartmouth\.edu$/;

export function checkPersonalEmail(raw: string): Checked {
  const email = raw.trim().toLowerCase();
  if (email === "") return ok("");
  if (!EMAIL_RE.test(email) || SCHOOL_DOMAIN_RE.test(email.split("@")[1])) return fail(PERSONAL_EMAIL_HINT);
  return ok(email);
}

export function checkPhoneNumber(raw: string): Checked {
  const text = raw.trim();
  if (text === "") return ok("");
  if (!/^\+?[\d\s().-]+$/.test(text)) return fail(PHONE_HINT);
  const digits = text.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 ? ok(text) : fail(PHONE_HINT);
}

export function checkNetId(raw: string): Checked {
  const netId = raw.trim().toLowerCase();
  if (netId === "") return ok("");
  return /^[a-z][a-z0-9]{3,9}$/.test(netId) ? ok(netId) : fail(NETID_HINT);
}

export function checkLinkedinUrl(raw: string): Checked {
  const url = normalizeLinkedinUrl(raw);
  return url === null ? fail(LINKEDIN_SHAPE_HINT) : ok(url);
}

export function checkPersonalSite(raw: string): Checked {
  const text = raw.trim();
  if (text === "") return ok("");
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || /\s/.test(text)) {
      return fail(PERSONAL_SITE_HINT);
    }
    return ok(withScheme);
  } catch {
    return fail(PERSONAL_SITE_HINT);
  }
}
