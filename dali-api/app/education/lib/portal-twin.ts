// The /portal/education mirror of a member-shell education path, or null when
// there is none. The member layout's non-member gate maps a Dartmouth account
// with no DALIMember row onto this twin so a deep link (a public apply link, a
// bookmark, an internal nav) keeps its offering instead of dropping the student
// on the bare portal home. Every member education browsing surface has a 1:1
// portal route:
//   /education                                → /portal/education
//   /education/:id[/apply|/hub|/page/:p|/assignments/:a]
//                                             → /portal/education/…
// Returns null for /education/manage and /education/offerings (external
// instructors stay in the shell), /education/ce-credit (members only) and for
// /education/compliance (Core-only) —
// the caller decides stay-vs-/portal for those. /education/check-in/:id is
// excluded too, but defensively: that route lives outside the member layout
// precisely so the gate never sees it, and both shells link students to it.
//
// Kept in a client-safe file (no Prisma), like feature-flags.ts, so its test
// needs no database. The gate lives in routes/layout.tsx, which runs in parallel
// with — and whose redirect wins over — each education route's own
// redirectNonMemberToPortalEducation, so this mapping has to be applied there too.
export function educationPortalTwin(pathname: string): string | null {
  if (pathname.startsWith("/education/manage")) return null;
  if (pathname === "/education") return "/portal/education";
  const offeringTwin =
    /^\/education\/(?!compliance$|ce-credit$|offerings$|check-in\/)[^/]+(?:\/(?:apply|hub|page\/[^/]+|assignments\/[^/]+))?$/;
  return offeringTwin.test(pathname)
    ? pathname.replace(/^\/education/, "/portal/education")
    : null;
}
