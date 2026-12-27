import type { Question } from "~/types";
import { isLayoutOnly, parseFileAnswer } from "~/forms/lib/form-answers";
import { visibleQuestions } from "~/forms/lib/form-logic";

export const HIDDEN_ANSWER = "Hidden in blind review";
const MASK = "•";

export type ApplicantIdentity = {
  firstName?: string | null;
  lastName?: string | null;
  nameOnFile?: string | null;
  netId?: string | null;
  handle?: string | null;
  githubUsername?: string | null;
  phoneNumber?: string | null;
};

export type IdentityMask = (text: string) => string;

const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
const SITE_ENDINGS =
  "com|org|net|edu|io|dev|me|app|co|design|xyz|site|website|page|ai|art|studio|info|tech|space|us|uk|ca|so|work|works|gg|tv|fm|sh|be|bio|link|online|blog";
const WHOLE_LINK = new RegExp(`^(?:https?:\\/\\/\\S+|(?:[a-z0-9-]+\\.)+(?:${SITE_ENDINGS})(?:\\/\\S*)?)$`, "i");
const LINK_IN_TEXT = new RegExp(
  `(?:https?:\\/\\/|www\\.)\\S+|(?<![\\p{L}\\p{N}_.@•-])(?:[\\p{L}\\p{N}-]+\\.)+(?:[a-z]{2,}\\/\\S+|(?:${SITE_ENDINGS})(?![\\p{L}\\p{N}_@-])\\/?)`,
  "giu",
);
const AFTER_LINK = /(?<![.,;:!?)\]}>'"’”])[.,;:!?)\]}>'"’”]+$/;
const NOT_A_SITE = /^(?:asp|ado|vb)\.net$|^(?:socket|draw)\.io$/i;
const NEXT_SENTENCE = /^[^/]+\.[A-Z][a-z]+$/;

const COMMON_WORD_NAMES = new Set(
  (
    "ace all amber and angel any april art ash august autumn baker bay bell ben best bill bishop black blue bond bonny booth brand brook brooks brown buck bush " +
    "can chip crown cross dash deal dev diamond don dove " +
    "carol case cash chance chase christian christmas clay cliff cole cook crew crystal daisy dale dan dawn day dean dell destiny do drew duke earl early " +
    "eden ever faith fall field fields fisher flora ford forest fox francis frank freedom gene ginger glass glen gold good grace grant gray green grey guy hall " +
    "happy harmony harper haven hazel heath heather hill holly honor hope hunt hunter iris ivory ivy jack jade jasmine jean jewel jordan josh journey joy judge " +
    "june justice king lake lane large laurel law lay lee lily little long lord love mark marks mason max may mercy miles mill miller min moon moore moss new " +
    "noble noel north oak ocean olive page paris park parker parks patience pearl penny peace pierce porter potter price prince queen rain ray read reed rich " +
    "rice ride river rivers rob robin rock rose round royal ruby rush rusty sage sandy savannah sea serenity short sky small song south spring star sterling " +
    "stone story strong sue summer sun sung sunny swift taylor trinity troy true turner valley victor victory violet wade walker wall ward waters way weaver " +
    "web wells west white will willow winter wise wolf wood woods wright yes you young " +
    "banks bird butler camp chin church dance data english fan farmer fish french friend gates golden guest hand hands head heaven hero hills " +
    "holiday house hung kind kit knight lamb land leaf light lock main major man march marsh melody merry miracle more night noon pace pan " +
    "pat peak pine poet pool poppy power powers proud ran sailor sand sands sang scout sharp shepherd shine sign silver singer skip smart snow " +
    "son sons sparks street strange stream sunshine sweet tan temple tower van walk wild win wing wish wit won worth yard"
  ).split(" "),
);

const FOLLOWS_I_AM = new Set(
  "an as at by do ever glad go good happy in just kind long new no of on one open or proud rich right so the to true up very wise young".split(" "),
);
const UNSPACED_SCRIPT = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}]+$/u;

const LETTERS: Record<string, string> = {
  ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D", ð: "d", Ð: "D", ı: "i", ß: "ss", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", þ: "th", Þ: "Th",
};

function foldCharacter(char: string): string {
  if (char <= "\x7f") return char === "`" ? "'" : char;
  if (/['’‘ʼ´′]/.test(char)) return "'";
  if (/[“”„]/.test(char)) return '"';
  if (/[\u2010-\u2015]/.test(char)) return "-";
  return LETTERS[char] ?? char.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").normalize("NFC");
}

const fold = (text: string) => Array.from(text, foldCharacter).join("");

function maskFolded(text: string, mask: (folded: string) => string): string {
  const starts: number[] = [];
  const ends: number[] = [];
  const pieces: string[] = [];
  let at = 0;
  for (const char of text) {
    const piece = foldCharacter(char);
    const end = at + char.length;
    pieces.push(piece);
    if (!piece && ends.length) ends[ends.length - 1] = end;
    for (let i = 0; i < piece.length; i++) {
      starts.push(at);
      ends.push(end);
    }
    at = end;
  }
  const folded = pieces.join("");
  const masked = mask(folded);
  if (masked === folded) return text;

  let out = "";
  let cursor = 0;
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] !== MASK || folded[i] === MASK || ends[i] <= cursor) continue;
    out += text.slice(cursor, Math.max(cursor, starts[i])) + MASK.repeat(ends[i] - Math.max(cursor, starts[i]));
    cursor = ends[i];
  }
  return out + text.slice(cursor);
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namePattern = (s: string) => escaped(s).replace(/'/g, "'?");
const NAME_START = "(?<![\\p{L}\\p{N}])";
const NAME_END = "(?![\\p{L}\\p{N}]|'[tT](?!\\p{L}))";
const wholeName = (sources: string[], flags: string) => new RegExp(`${NAME_START}(?:${sources.join("|")})${NAME_END}`, flags);

const letterCount = (parts: string[]) => [...parts.join("").replace(/'/g, "")].length;
const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const casings = (s: string) => [
  s === s.toLowerCase() || s === s.toUpperCase() ? capitalised(s.toLowerCase()) : s,
  s.toUpperCase(),
];

const nameParts = (value: string | null | undefined) =>
  fold(value ?? "")
    .split(/[\s\-()"/,.]+/)
    .map((part) => part.replace(/^'+|'+$/g, ""))
    .filter(Boolean);

const spaced = (parts: string[]) => {
  const least = letterCount(parts) >= 5 || parts.every((p) => UNSPACED_SCRIPT.test(p)) ? 0 : 1;
  return parts
    .map((part, i) => {
      if (i === parts.length - 1) return namePattern(part);
      const separator = part.length === 1 ? "[\\s,._-]" : "(?:(?!\\.\\s)[\\s,._-])";
      return `${namePattern(part)}${separator}{${least},6}`;
    })
    .join("");
};

function fullNames(first: string[], last: string[]): string[][] {
  const choices = (parts: string[]) => [parts, ...(parts.length > 1 ? parts.filter((p) => p.length > 1).slice(0, 6).map((p) => [p]) : [])];
  if (!first.length || !last.length) return [];
  return choices(first).flatMap((f) => choices(last).flatMap((l) => [[...f, ...l], [...l, ...f]]));
}

const dots = (hit: string) => MASK.repeat(hit.length);

type LinkSpan = { start: number; text: string };

function linksInText(text: string): LinkSpan[] {
  return [...text.replace(EMAIL, dots).matchAll(LINK_IN_TEXT)]
    .map((hit) => ({ start: hit.index, length: hit[0].replace(AFTER_LINK, "").length }))
    .map(({ start, length }) => ({ start, text: text.slice(start, start + length) }))
    .filter((link) => !NOT_A_SITE.test(link.text) && !NEXT_SENTENCE.test(link.text));
}

const openable = (link: string) => (/^https?:\/\//i.test(link) ? link : `https://${link}`);

/**
 * Replaces the applicant's name, NetID, handles, phone, any email address and any link with dots.
 * The length is kept because reviewers' highlights are stored as offsets into the text.
 */
export function identityMask(user: ApplicantIdentity): IdentityMask {
  const first = nameParts(user.firstName);
  const last = nameParts(user.lastName);
  const onFile = nameParts(user.nameOnFile);
  const patterns: RegExp[] = [];

  const full = [...fullNames(first, last), ...(onFile.length > 1 ? [onFile] : [])];
  if (full.length) {
    patterns.push(new RegExp(`${NAME_START}(?:${full.map(spaced).join("|")})(?!\\p{L})`, "giu"));
    const camelCase = full.map((parts) => parts.map((p) => namePattern(capitalised(p))).join(""));
    patterns.push(new RegExp(`${NAME_START}(?:${camelCase.join("|")})(?!\\p{Ll})`, "gu"));
    const unspaced = full.filter((parts) => parts.every((p) => UNSPACED_SCRIPT.test(p)));
    if (unspaced.length) patterns.push(new RegExp(unspaced.map(spaced).join("|"), "gu"));
  }

  const handles = [user.netId, user.handle, user.githubUsername].map((v) => fold(v?.trim() ?? "")).filter((v) => v.length > 2);
  const names = [...new Set([...first, ...last, ...onFile, ...handles])]
    .filter((n) => n.length > 1)
    .sort((a, b) => b.length - a.length);
  const unspaced = names.filter((n) => UNSPACED_SCRIPT.test(n));
  const alsoAWord = names.filter((n) => !unspaced.includes(n) && (n.length < 3 || COMMON_WORD_NAMES.has(n.toLowerCase())));
  const onlyAName = names.filter((n) => !unspaced.includes(n) && !alsoAWord.includes(n));
  if (unspaced.length) patterns.push(new RegExp(unspaced.map(escaped).join("|"), "gu"));
  if (onlyAName.length) patterns.push(wholeName(onlyAName.map(namePattern), "giu"));
  if (alsoAWord.length) patterns.push(wholeName([...new Set(alsoAWord.flatMap(casings))].map(namePattern), "gu"));

  const introduced = (phrases: string, given: string[]) => {
    if (given.length) {
      patterns.push(new RegExp(`(?<=\\b(?:${phrases})\\s{1,3})(?:${given.map(namePattern).join("|")})${NAME_END}`, "giu"));
    }
  };
  introduced("name is|name's|call me|goes by|go by", first);
  introduced("i'?m|i am", first.filter((n) => !FOLLOWS_I_AM.has(n.toLowerCase())));

  const digits = (user.phoneNumber ?? "").replace(/\D/g, "").slice(-10);
  if (digits.length >= 7) patterns.push(new RegExp(`(?<!\\d)${[...digits].join("[\\s().-]*")}(?!\\d)`, "g"));

  const mask = (text: string) =>
    maskFolded(text.replace(EMAIL, dots), (folded) => patterns.reduce((out, pattern) => out.replace(pattern, dots), folded));

  return (text) => {
    let out = "";
    let cursor = 0;
    for (const link of linksInText(text)) {
      out += mask(text.slice(cursor, link.start)) + "Link".padEnd(link.text.length, MASK);
      cursor = link.start + link.text.length;
    }
    return out + mask(text.slice(cursor));
  };
}

const NOT_PROSE_KEY = /(^|[a-z])(id|name|type|status|stage|role|key|color|url|at)$/i;

/** Masks every piece of prose inside a value, leaving ids, dates, enums and staff names alone. */
export function maskProse<T>(value: T, mask: IdentityMask): T {
  if (typeof value === "string") return mask(value) as T;
  if (Array.isArray(value)) return value.map((v) => maskProse(v, mask)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, typeof v === "string" && NOT_PROSE_KEY.test(k) ? v : maskProse(v, mask)]),
    ) as T;
  }
  return value;
}

const IDENTIFYING_LABEL = [
  /^\W*(what('s| is) )?(your |the applicant's )?names?\W*$/,
  /\b(first|last|full|middle|family|given|legal|preferred|chosen)\s+names?\b/,
  /\b(your|applicant'?s?)\s+((real|own|actual|display|user|slack|github|instagram)\s+)?names?\b/,
  /\b(sur|nick)names?\b/,
  /\bnet\s?-?id\b/,
  /\b(student|dartmouth)\s+id\b/,
  /\b(headshot|selfie)\b|\b(photo|picture) of (you|yourself)\b|\b(your|profile) (photo|picture)\b/,
];

const PHONE_NUMBER = "(?:(?:cell|mobile)\\s*)?(?:phone|cell|mobile)\\s*(?:number|no\\b\\.?|#)";
const CONTACT = `(?:${PHONE_NUMBER}|(?:cell\\s?|mobile\\s)?phone|e-?mail(?: address)?|birth\\s?da(?:y|te)|linked\\s?in(?: (?:url|link|profile|page|account|handle))*)`;
const LABEL_END = "\\W*(?:\\(.*|optional\\W*)?$";
const ASKING = "(?:what(?:'s| is)|when(?:'s| is)|please|enter|share|provide|add|link to|your|the applicant's|personal|best|preferred|school|dartmouth)";
const WHOLE_CONTACT_LABEL = new RegExp(`^\\W*(?:${ASKING}\\W+)*(?:${CONTACT}|cell|mobile)${LABEL_END}`);

const IDENTIFYING_WRITTEN_LABEL = [
  WHOLE_CONTACT_LABEL,
  /\bpronouns?\b/,
  /\bdate of birth\b/,
  /\b(instagram|facebook|twitter|github|slack|social media)\s+(user\s?name|handle|account)\b/,
];

const IDENTIFYING_SHORT_LABEL = [
  new RegExp(`\\b${PHONE_NUMBER}`),
  /\be-?mail address\b/,
  new RegExp(`\\b${CONTACT}${LABEL_END}`),
  new RegExp(`(?:^\\W*|\\byour (?:[\\w-]+ )?|\\bbest )(?:${CONTACT}|cell|mobile)(?:\\s*[,;:/&(]| (?:and|or|so|if|for|to|where|that|we)\\b)`),
  /\b(class|grad|graduation|graduating) (year|class)\b|\byear of graduation\b|\bclass of\b|\bwhat year are you\b|\bwhen (do|will) you graduate\b/,
  /\b(gender|ethnicity|race|nationality)\b/,
];

const UPLOAD_TYPES: ReadonlySet<Question["type"]> = new Set(["file", "github_url", "figma_url", "drive_url"]);

export function isIdentifyingQuestion(q: Pick<Question, "type" | "data">): boolean {
  if (q.type === "email" || q.data?.prefill === "me.name" || q.data?.prefill === "me.email") return true;
  const label = (q.data?.label ?? "").toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const asks = (patterns: RegExp[]) => patterns.some((p) => p.test(label));
  if (asks(IDENTIFYING_LABEL) || (q.type !== "textarea" && /^\W*photo\W*$/.test(label))) return true;
  if (UPLOAD_TYPES.has(q.type)) return false;
  return asks(IDENTIFYING_WRITTEN_LABEL) || (q.type !== "textarea" && asks(IDENTIFYING_SHORT_LABEL));
}

const LINK_NAMES: Partial<Record<Question["type"], string>> = {
  github_url: "GitHub-link",
  figma_url: "Figma-link",
  drive_url: "Drive-link",
};

const FIXED_CHOICE_TYPES: ReadonlySet<Question["type"]> = new Set([
  "select", "scale", "date", "number", "skills_rating", "reference",
]);

export function neutralFileName(key: string, index: number): string {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(key)?.[1]?.toLowerCase();
  return `File-${index + 1}${ext ? `.${ext}` : ""}`;
}

/** The address a link answer opens, or null when the answer is not just a link. */
export function linkAnswer(type: Question["type"], raw: unknown): string | null {
  if (typeof raw !== "string" || !(type in LINK_NAMES || type === "text" || type === "textarea")) return null;
  const value = raw.trim();
  if (!WHOLE_LINK.test(value)) return null;
  return openable(value);
}

/** The addresses inside a written answer, in the order they appear. */
export function proseLinks(type: Question["type"], raw: unknown): string[] {
  if (typeof raw !== "string" || (type !== "text" && type !== "textarea") || linkAnswer(type, raw)) return [];
  return linksInText(raw).map((link) => openable(link.text));
}

export type AnswerHref = (args: { questionKey: string; index: number; name: string }) => string;

/**
 * The form a blind reviewer may see. Identifying answers say they are hidden, uploads and links
 * become addresses on our own site that don't carry the file name or the profile they point at,
 * and prose is masked, with the links it held listed after it. Answers to questions that are no longer on the form are dropped, since
 * nothing says what they asked.
 */
export function blindAnswers(
  questions: Question[],
  answers: unknown,
  { mask, href }: { mask: IdentityMask; href: AnswerHref },
): { questions: Question[]; answers: Record<string, string> } {
  const given = (answers && typeof answers === "object" ? answers : {}) as Record<string, unknown>;
  const outQuestions: Question[] = [];
  const outAnswers: Record<string, string> = {};

  for (const original of visibleQuestions(questions, given)) {
    const { showIf: _rule, ...data } = original.data;
    const q: Question = { ...original, data };
    const raw = given[q.key];
    const blank = raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0);

    if (isLayoutOnly(q.type) || blank) {
      outQuestions.push(q);
    } else if (isIdentifyingQuestion(q)) {
      outQuestions.push({ ...q, type: "text" });
      outAnswers[q.key] = HIDDEN_ANSWER;
    } else if (q.type === "file") {
      const hrefs = parseFileAnswer(raw).map((key, index) =>
        href({ questionKey: q.key, index, name: neutralFileName(key, index) }),
      );
      outQuestions.push(q);
      outAnswers[q.key] = hrefs.length === 1 ? hrefs[0] : JSON.stringify(hrefs);
    } else if (linkAnswer(q.type, raw)) {
      outQuestions.push({ ...q, type: "file" });
      outAnswers[q.key] = href({ questionKey: q.key, index: 0, name: LINK_NAMES[q.type] ?? "Link" });
    } else {
      outQuestions.push(q);
      outAnswers[q.key] = FIXED_CHOICE_TYPES.has(q.type) ? (raw as string) : maskProse(raw as string, mask);
      const links = proseLinks(q.type, raw).map((_, index) =>
        href({ questionKey: q.key, index, name: `Link-${index + 1}` }),
      );
      if (links.length) {
        const key = `${q.key}~links`;
        outQuestions.push({ key, type: "file", required: false, data: { label: `Links in "${q.data.label}"` } } as Question);
        outAnswers[key] = links.length === 1 ? links[0] : JSON.stringify(links);
      }
    }
  }
  return { questions: outQuestions, answers: outAnswers };
}
