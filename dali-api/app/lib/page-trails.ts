import type { Crumb } from "~/components/Breadcrumbs";

type Person = { firstName?: string | null; lastName?: string | null } | null | undefined;

/** The lists a record's trail points back to, by the name the rail or the tab gives them. */
export const LISTS = {
  mentorship: { label: "Mentorship", to: "/mentorship" },
  mentorshipNotes: { label: "Notes", to: "/mentorship/browse" },
  people: { label: "People", to: "/members" },
  attendance: { label: "Attendance", to: "/attendance" },
  projects: { label: "Projects", to: "/projects" },
  resources: { label: "Resources", to: "/resources" },
  toSign: { label: "Documents to sign", to: "/sign" },
  stories: { label: "Stories", to: "/stories" },
  gallery: { label: "Gallery", to: "/community/gallery" },
  offerings: { label: "Offerings", to: "/education/offerings" },
  teaching: { label: "Teaching", to: "/education/teaching" },
  certificateTemplates: { label: "Certificate templates", to: "/education/certificate-templates" },
  journeys: { label: "Journeys", to: "/journeys" },
  hiringWork: { label: "My work", to: "/hiring" },
  hiringApplications: { label: "Applications", to: "/hiring/applications" },
  hiringDomain: { label: "Domain", to: "/hiring/domain-lead" },
  hiringCycles: { label: "Cycles", to: "/hiring/lead" },
  hiringLibrary: { label: "Library", to: "/hiring/library" },
  portalApplications: { label: "My applications", to: "/portal/applications" },
  portalEducation: { label: "Education", to: "/portal/education" },
  partnerHome: { label: "Home", to: "/partner" },
} satisfies Record<string, Crumb>;

export function personLabel(person: Person, fallback: string): string {
  return [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim() || fallback;
}

/** A course in the applicant portal, then whatever page of it is open. */
export function portalCourseTrail(offering: { id: string; title: string } | undefined, ...rest: Crumb[]): Crumb[] {
  return [
    LISTS.portalEducation,
    ...(offering ? [{ label: offering.title, to: `/portal/education/${offering.id}` }] : []),
    ...rest,
  ];
}

/** The open tab of a page that keeps its tab in the query string. */
export function tabCrumb<K extends string>(
  params: URLSearchParams,
  key: string,
  labels: Record<K, string>,
  fallback: K,
): Crumb {
  const value = params.get(key);
  return { label: labels[value !== null && Object.hasOwn(labels, value) ? (value as K) : fallback] };
}
