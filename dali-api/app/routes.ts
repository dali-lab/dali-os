import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";
import { LEGACY_REDIRECTS } from "./lib/legacy-redirects";

export default [
  // UI routes wrapped in the app layout (navbar + view toggle)
  layout("routes/layout.tsx", [
    index("routes/home.tsx"),
    route("profile", "routes/profile.tsx"),
    route("onboarding", "routes/onboarding.tsx"),
    route("calendar", "calendar/routes/calendar.tsx"),
    route("calendar/rooms", "rooms/routes/rooms.tsx"),
    route("calendar/booking-links", "booking/routes/calendar.booking-links.tsx"),
    route("calendar/booking-links/new", "booking/routes/calendar.booking-links.new.tsx"),
    route("calendar/booking-links/:id", "booking/routes/calendar.booking-links.$id.tsx"),
    route("email", "email/routes/email.tsx"),
    // One meeting surface: details, note link, and attendance (roster + self
    // check-in QR + wallet scan) in one place.
    route("calendar/meeting/:id", "calendar/routes/calendar.meeting.$id.tsx"),
    // Standalone self-check-in surface for meetings without a meeting note.
    route("calendar/check-in/:id", "calendar/routes/calendar.check-in.$id.tsx"),
    // Organizer/Core scan station: scan members' wallet passes to mark them
    // present (the inverse of self-check-in).
    route("calendar/scan/:meetingId", "calendar/routes/calendar.scan.$meetingId.tsx"),
    // My tasks surface: Open tasks + browsable notification history.
    route("notifications", "routes/notifications.tsx"),
    // Lab-wide attendance: every meeting/event the viewer is invited to, with its
    // roster. Lives under General; replaced the retired Core-only overview.
    route("attendance", "routes/attendance.tsx"),
    route("expenses", "expenses/routes/expenses.tsx"),
    route("paperwork", "paperwork/routes/paperwork.tsx"),
    // Document signing: the member "documents to sign" inbox + per-agreement
    // fill/sign page. The app gate (layout loader) redirects here when a
    // required agreement is unsigned.
    route("sign", "signing/routes/sign._index.tsx"),
    route("sign/:bindingId", "signing/routes/sign.$bindingId.tsx"),
    route("sign/:bindingId/pdf", "signing/routes/sign.$bindingId.pdf.ts"),

    // Hiring section. /hiring is My work (the viewer's reviews, interviews and
    // delibs mirror); the tools below are the sidebar's Hiring sub-tabs.
    route("hiring", "hiring/routes/hiring.tsx"),
    route("hiring/reviewer/application/:id", "hiring/routes/reviewer.application.$id.tsx"),
    // Read-only view of this same applicant's earlier, already-decided
    // submission — reviews/decisions from that cycle are never shown.
    route(
      "hiring/reviewer/application/:id/prior/:priorId",
      "hiring/routes/reviewer.application.$id.prior.$priorId.tsx",
    ),
    // Applications database: list of all submissions for a cycle, scoped by
    // role (Core = all domains, reviewer = own domains). Read-only detail.
    route("hiring/applications", "hiring/routes/applications.tsx"),
    route("hiring/applications/:domainApplicationId", "hiring/routes/applications.$domainApplicationId.tsx"),
    route("hiring/domain-lead", "hiring/routes/domain-lead.tsx"),
    route("hiring/domain-lead/application/:id", "hiring/routes/domain-lead.application.$id.tsx"),
    route("hiring/domain-lead/delibs/:id", "hiring/routes/domain-lead.delibs.$id.tsx"),
    route("hiring/lead", "hiring/routes/lead.tsx"),
    route("hiring/lead/cycle/:id", "hiring/routes/lead.cycle.$id.tsx"),
    // Cross-cycle by design (accepting off a waitlist may land in a later
    // cycle), so it lives beside the other hiring tools, not under /lead.
    route("hiring/waitlists", "hiring/routes/waitlists.tsx"),
    // Accepted-applicant provisioning board (DALI email, Slack, Figma,
    // profile form) — Core-only, same sensitivity tier as the lead dashboard.
    route("hiring/onboarding", "hiring/routes/onboarding.tsx"),
    // Library — an embedded view of the Hiring drive space (rubrics, application
    // templates, challenge/application forms). Reuses the unified Drive hub; the
    // detail pages (rubrics, agreements) keep their original paths.
    route("hiring/library", "hiring/routes/library.tsx"),
    // Config surface for the Hiring folder set (repoint / create / clear the
    // Hiring singleton's slots) — Core-only, the Hiring peer of /core/drive-folders.
    route("hiring/drive-folders", "hiring/routes/hiring.drive-folders.tsx"),
    route("hiring/rubrics/:id", "hiring/routes/rubrics.$id.tsx"),
    route("hiring/confidentiality-agreements/:id", "hiring/routes/confidentiality-agreements.$id.tsx"),
    route("hiring/cycles/:cycleId/confidentiality", "signing/routes/hiring.cycles.$cycleId.confidentiality.tsx"),
    route("hiring/interviews/:interviewId", "hiring/routes/interviews.$interviewId.tsx"),

    // Admin: an Overview plus one section per tool family, each with its tools
    // as tabs (app/admin/adminNav.tsx). A section's own URL opens its first tab.
    route("admin", "admin/routes/admin.tsx"),
    route("admin/payroll", "admin/routes/admin.section.ts", { id: "admin-section-payroll" }),
    route("admin/payroll/hire-setup", "admin/routes/admin.payroll-export.tsx"),
    route("admin/payroll/reconcile", "admin/routes/admin.payroll.tsx"),
    route("admin/accounts", "admin/routes/admin.section.ts", { id: "admin-section-accounts" }),
    route("admin/accounts/users", "admin/routes/admin.site-users.tsx"),
    route("admin/accounts/security", "admin/routes/admin.security.tsx"),
    route("admin/accounts/service-accounts", "admin/routes/admin.service-accounts.tsx"),
    route("admin/accounts/service-accounts/:id", "admin/routes/admin.service-accounts.$id.tsx"),
    route("admin/messaging", "admin/routes/admin.section.ts", { id: "admin-section-messaging" }),
    route("admin/messaging/outbox", "admin/routes/admin.outbound-messages.tsx"),
    route("admin/messaging/senders", "admin/routes/admin.email-senders.tsx"),
    route("admin/insights", "admin/routes/admin.section.ts", { id: "admin-section-insights" }),
    route("admin/insights/analytics", "admin/routes/admin.analytics.tsx"),
    route("admin/insights/ai-usage", "admin/routes/admin.ai-usage.tsx"),
    route("admin/insights/games", "admin/routes/admin.games.tsx"),
    route("admin/insights/audit-log", "admin/routes/admin.activity.tsx"),
    route("admin/platform", "admin/routes/admin.section.ts", { id: "admin-section-platform" }),
    route("admin/platform/jobs", "admin/routes/admin.jobs.tsx"),
    route("admin/platform/flags", "admin/routes/admin.feature-flags.tsx"),
    route("admin/infrastructure", "admin/routes/admin.infrastructure.tsx"),
    route("admin/onboarding", "admin/routes/admin.activities.tsx"),
    route("admin/onboarding/:id", "admin/routes/admin.activities.$id.tsx"),
    route("admin/rooms", "rooms/routes/admin.rooms.tsx"),
    route("admin/members", "admin/routes/admin.members.tsx"),
    route("admin/domains", "admin/routes/admin.domains.tsx"),
    // Document signing: author agreements, place fields, put versions in force,
    // track signatories.
    route("core/agreements", "signing/routes/core.agreements.tsx"),
    route("core/agreements/:id", "signing/routes/core.agreements.$id.tsx"),
    route("core/agreements/:id/signature/:sigId", "signing/routes/core.agreements.$id.signature.$sigId.tsx"),
    route("core/agreements/:id/signature/:sigId/pdf", "signing/routes/core.agreements.$id.signature.$sigId.pdf.ts"),
    route("api/agreements/people", "signing/routes/api.agreements.people.ts"),
    route("api/agreements/issue", "signing/routes/api.agreements.issue.ts"),

    // Core: the lab-process area. Old addresses redirect through LEGACY_REDIRECTS.
    route("core", "core/routes/core.hub.tsx"),
    route("core/milestones", "core/routes/core.milestones.tsx"),
    route("core/staffing", "core/routes/core.staffing.tsx"),
    route("core/intent-to-work", "core/routes/core.intent-to-work.tsx"),
    route("core/intent-to-work/:userId", "core/routes/core.intent-to-work.$userId.tsx"),
    route("core/project-bids", "core/routes/core.project-bids.tsx"),
    route("core/project-bids/:userId", "core/routes/core.project-bids.$userId.tsx"),
    route("core/level-up", "core/routes/core.level-up.tsx"),
    route("core/level-up/:userId", "core/routes/core.level-up.$userId.tsx"),
    route("core/term-forms", "core/routes/core.term-forms.tsx"),
    route("core/term-forms/:slot", "core/routes/core.term-forms.$slot.tsx"),
    route("core/settings", "core/routes/core.settings.tsx"),
    route("core/access", "core/routes/core.access.tsx"),
    route("core/drive-folders", "core/routes/core.drive-folders.tsx"),
    route("core/slack", "core/routes/core.slack.tsx"),
    route("core/communications", "core/routes/core.communications.tsx", [
      index("core/routes/core.communications._index.tsx"),
      route("announcements", "core/routes/core.communications.announcements.tsx"),
      route("listserv", "core/routes/core.communications.listserv.tsx"),
      route("banners", "core/routes/core.communications.banners.tsx"),
      route("banners/:bannerId", "core/routes/core.communications.banners.$bannerId.tsx"),
      route("email", "core/routes/core.communications.email.tsx"),
    ]),

    // Partner CRM — the internal partner pipeline (board, directory, org and
    // application records), Core-only. The external portal at /partner/*
    // (singular) is a separate surface and does not move.
    layout("partners/routes/partners-crm-layout.tsx", [
      route("core/partners", "partners/routes/core.partners.tsx"),
      route("core/partners/renewals", "partners/routes/core.partners.renewals.tsx"),
      route("core/partners/planning", "partners/routes/core.partners.planning.tsx"),
      route("core/partners/directory", "partners/routes/core.partners.directory.tsx"),
      route("core/partners/referrals", "partners/routes/core.partners.referrals.tsx"),
      route("core/partners/reports", "partners/routes/core.partners.reports.tsx"),
      route("core/partners/settings", "partners/routes/core.partners.settings.tsx"),
    ]),
    route("core/alumni", "alumni/routes/core.alumni.tsx"),
    route("core/expenses", "expenses/routes/core.expenses.tsx"),
    route("core/partners/referrals/:id", "partners/routes/core.partners.referrals.$id.tsx"),
    // Literal segments above the param routes (repo route-ordering convention).
    route("core/partners/applications/:id", "partners/routes/core.partners.applications.$id.tsx"),
    route("core/partners/orgs/:orgId", "partners/routes/core.partners.orgs.$orgId.tsx"),
    route("core/partners/contacts/:contactId", "partners/routes/core.partners.contacts.$contactId.tsx"),

    // Projects. The bare /projects route is the area hub (the project list).
    route("projects", "projects/routes/projects.hub.tsx"),
    route("projects/:id", "projects/routes/projects.$id.tsx"),
    route("projects/:id/showcase", "projects/routes/projects.$id.showcase.tsx"),
    route("projects/:id/infrastructure", "projects/routes/projects.$id.infrastructure.tsx"),
    route(
      "projects/:id/partner-view",
      "projects/routes/projects.$id.partner-view.tsx",
    ),
    route(
      "projects/:id/public-view",
      "projects/routes/projects.$id.public-view.tsx",
    ),

    // Stories: a curated front page of member blog posts (Community).
    // One story, read or written, sits outside the Stories layout: no masthead.
    route("stories", "routes/stories.tsx", [index("routes/stories._index.tsx")]),
    route("stories/:postId", "routes/stories.$postId.tsx"),
    route("stories/write/:postId", "routes/stories.write.$postId.tsx"),
    route("api/blog-posts", "routes/api.blog-posts.ts"),
    // Resources: a card per domain, each a blank page its leads lay out
    // with the editor's "/" blocks.
    route("resources", "routes/resources.tsx"),
    route("resources/:pageId", "routes/resources-layout.tsx", [
      index("routes/resources.$pageId.tsx"),
      route("docs/:docId", "routes/resources.$pageId.docs.$docId.tsx"),
    ]),
    route("api/link-preview", "routes/api.link-preview.ts"),
    // DALI OS feedback: the feature request feed the shell's feedback button posts to.
    route("feedback", "routes/feedback.tsx"),

    // Partner Bounty — member-facing referral hub. Quiz-gated entry at /refer;
    // /refer/new is the tier-specific submission form.
    route("refer", "partners/routes/refer.tsx"),
    route("refer/new", "partners/routes/refer.new.tsx"),
    route("refer/done", "partners/routes/refer.done.tsx"),

    // Drive — the unified documents + files + forms + agreements hub. This is the
    // only browsing surface; the old /documents and /forms hubs have been removed
    // (their editor/viewer deep-link routes remain, below).
    route("drive", "routes/drive.hub.tsx"),
    // Unified Templates gallery (documents, forms, mentor notes, email,
    // agreements), gated behind the `templates` feature flag.
    route("drive/templates", "routes/drive.templates.tsx"),
    // Resolves a page id to its place in the Drive (Reveal in Drive).
    route("drive/reveal/:pageId", "routes/drive.reveal.$pageId.ts"),

    // Documents & files — full-page reusable editor + file viewer. Literal
    // "file" segment precedes the :pageId param so it isn't captured. Browsing
    // lives in the unified Drive (/drive); these routes are the deep-link
    // editor/viewer the Drive opens into.
    route("documents/file/:fileId", "routes/documents.file.$fileId.tsx"),
    // Agreement authoring in the Drive. Literal "agreement" segment must precede
    // any :pageId param so it isn't captured. Re-exports the admin implementation
    // — one authoring surface, two URLs.
    route("documents/agreement/:id", "signing/routes/documents.agreement.$id.tsx"),
    route(
      "documents/agreement/:id/signature/:sigId",
      "signing/routes/documents.agreement.$id.signature.$sigId.tsx",
    ),
    route("whiteboard/:pageId", "routes/whiteboard.$pageId.tsx"),
    route("slides/:pageId", "routes/slides.$pageId.tsx"),
    route("slides/:pageId/export.pdf", "routes/slides.$pageId.export-pdf.ts"),
    route("slides/:pageId/html-preview/:elementId", "routes/slides.$pageId.html-preview.$elementId.ts"),
    route("slides/:pageId/present", "routes/slides.$pageId.present.tsx"),
    route("slides/:pageId/presenter", "routes/slides.$pageId.presenter.tsx"),
    route("documents/:pageId", "routes/documents.$pageId.tsx"),

    // Members directory (separate from admin/members)
    route("members", "members/routes/members.tsx"),
    route("members/groups", "members/routes/members.groups.tsx"),
    route("members/bulk", "members/routes/members.bulk.ts"),
    route("members/:id", "members/routes/members.$id.tsx"),
    // Community: map of where alumni are based (members + alumni).
    route("community", "members/routes/community.tsx"),
    route("community/events/:id/calendar.ics", "members/routes/community.events.$id.calendar.ts"),
    route("currently", "routes/currently.tsx"),
    // Community: the alumni map lives here in the sidebar, alongside these.
    route("community/opportunities", "community/routes/community.opportunities.tsx"),
    route("community/gallery", "community/routes/community.gallery.tsx"),
    route("community/gallery/new-count", "community/routes/community.gallery.new-count.ts"),
    route("community/gallery/albums", "community/routes/community.gallery.albums.ts"),
    route("community/gallery/filters", "community/routes/community.gallery.filters.ts"),
    route("community/gallery/albums/:albumId/download", "community/routes/community.gallery.albums.$albumId.download.ts"),
    route("community/gallery/:postId", "community/routes/community.gallery.$postId.tsx"),
    route("community/gallery/:postId/download", "community/routes/community.gallery.$postId.download.ts"),
    // Onboarding journeys (`onboarding-journeys` flag). /onboarding is the
    // first-login profile form, so the journeys live under their own prefix.
    layout("journeys/routes/journeys.layout.tsx", [
      route("journeys", "journeys/routes/journeys.tsx"),
      route("journeys/access", "journeys/routes/journeys.access.tsx"),
      route("journeys/reviews", "journeys/routes/journeys.reviews.tsx"),
      route("journeys/reviews/more", "journeys/routes/journeys.reviews.more.ts"),
      route("journeys/decks", "journeys/routes/journeys.decks.ts"),
      route("journeys/:domain", "journeys/routes/journeys.$domain.tsx"),
      route("journeys/:domain/:journeyId", "journeys/routes/journeys.$domain.$journeyId.tsx"),
      route("journeys/:domain/:journeyId/edit", "journeys/routes/journeys.$domain.$journeyId.edit.tsx"),
      route("journeys/:domain/:journeyId/history", "journeys/routes/journeys.$domain.$journeyId.history.ts"),
      route("journeys/:domain/:journeyId/preview", "journeys/routes/journeys.$domain.$journeyId.preview.tsx"),
      route("journeys/:domain/:journeyId/preview/:moduleId", "journeys/routes/journeys.$domain.$journeyId.preview.$moduleId.tsx"),
      route("journeys/:domain/:journeyId/:moduleId", "journeys/routes/journeys.$domain.$journeyId.$moduleId.tsx"),
    ]),
    // Coffee chat request: accept / decline (recipient) or status (sender).
    route("coffee-chats/:id", "members/routes/coffee-chats.$id.tsx"),

    // Education. Literal "manage" segments must precede the :offeringId param
    // so /education/manage/* isn't captured as an offering id.
    route("education", "education/routes/education.tsx"),
    route("education/compliance", "education/routes/education.compliance.tsx"),
    route("education/ce-credit", "education/routes/education.ce-credit.tsx"),
    // Browse-and-manage card list. Literal, so it must precede education/:offeringId.
    route("education/offerings", "education/routes/education.offerings.tsx"),
    route("education/teaching", "education/routes/education.teaching.tsx"),
    route("education/manage/new", "education/routes/education.manage.new.tsx"),
    route("education/manage/assignments/:assignmentId", "education/routes/education.manage.assignments.$assignmentId.tsx"),
    route("education/manage/:offeringId", "education/routes/education.manage.$offeringId.tsx"),
    // Certificate template library + editor (Core, flag: certificate-templates).
    // Before education/:offeringId so the literal path isn't read as an offering id.
    route("education/certificate-templates", "education/routes/education.certificate-templates.tsx"),
    route("education/certificate-templates/:templateId", "education/routes/education.certificate-templates.$templateId.tsx"),
    route("education/taskboard", "education/routes/education.taskboard.tsx"),
    route("education/:offeringId", "education/routes/education.$offeringId.tsx"),
    route("education/:offeringId/apply", "education/routes/education.$offeringId.apply.tsx"),
    route("education/:offeringId/hub", "education/routes/education.$offeringId.hub.tsx"),
    route("education/:offeringId/page/:pageId", "education/routes/education.$offeringId.page.$pageId.tsx"),
    route("education/:offeringId/assignments/:assignmentId", "education/routes/education.$offeringId.assignments.$assignmentId.tsx"),

    // Mentorship — weekly notes hub + browser + templates (Core).
    // Hidden from mentees entirely; gated server-side by canViewMentorship.
    route("mentorship", "mentorship/routes/mentorship.tsx"),
    route("mentorship/browse", "mentorship/routes/mentorship.browse.tsx"),
    route("mentorship/notes/:id", "mentorship/routes/mentorship.notes.$id.tsx"),

    // Forms. Browsing lives in the unified Drive (/drive); these are the
    // deep-link editor/responses surfaces plus the action-only mutation
    // endpoint the Drive and editor POST to.
    route("api/forms", "routes/api.forms.ts"),
    route("api/rubrics", "routes/api.rubrics.ts"),
    route("api/folder-receivers", "routes/api.folder-receivers.ts"),
    route("api/passkey-prompt", "routes/api.passkey-prompt.ts"),
    route("forms/edit/:formId", "forms/routes/forms.edit.$formId.tsx"),
    route("forms/preview-resolve", "forms/routes/forms.preview-resolve.ts"),

    // Internal applicant portal — Interns cycles (Fellowship, intern →
    // full-time) and Lab members cycles (member → Core). Authenticated member
    // routes (not under /portal) so members use their existing session rather
    // than the public portal built for external applicants. Both render the shared
    // internal-cycle portal. :cycleId is optional: without it the portal shows
    // the one open cycle, or a chooser when several are open.
    // Core's portal lives at /core/apply, not /core: the nav-regroup Core hub
    // (core/routes/core.hub.tsx) owns /core, so the hub loader redirects
    // eligible non-Core members here when a Lab members cycle is open.
    route("fellowship/:cycleId?", "routes/fellowship.tsx"),
    route("core/apply/:cycleId?", "routes/core.tsx"),

    // Settings — opened from the sidebar footer icon. Lives under the layout
    // so in-iframe navigation posts `dali:tabNavigated` and the workspace's
    // tab URL tracks it (a stale URL made re-clicking Settings focus the
    // drifted tab instead of reopening the hub).
    route("settings", "routes/settings.tsx", [
      index("routes/settings._index.tsx"),
      route("general", "routes/settings.general.tsx"),
      route("notifications", "routes/settings.notifications.tsx"),
      route("connections", "routes/settings.connections.tsx"),
      route("developer", "routes/settings.developer.tsx"),
      route("security", "routes/settings.security.tsx"),
    ]),
    // POST targets for the tabs' forms; a GET redirects to the owning tab.
    route("settings/calendar", "routes/settings.calendar.tsx"),
    route("settings/sessions", "routes/settings.sessions.tsx"),
    route("settings/slack", "routes/settings.slack.tsx"),
    route("settings/connected-apps", "routes/settings.connected-apps.tsx"),
    route("settings/developer/webhooks/:id", "routes/settings.developer.webhooks.$id.tsx"),

    // Help pages (same convention as Settings).
    route("help", "routes/help._index.tsx"),
    route("help/shortcuts", "routes/help.shortcuts.tsx"),
    route("help/articles/:slug", "routes/help.articles.$slug.tsx"),

    route("docs", "routes/docs-index.ts"),
    route("docs/*", "routes/docs.$.tsx"),
  ]),

  // Applicant portal (lightweight layout). /portal is the non-member home
  // dashboard; the hiring application tracker lives at /portal/hiring.
  layout("routes/applicant-layout.tsx", [
    route("portal", "routes/portal.tsx"),
    route("portal/hiring", "routes/portal.hiring.tsx"),
    route("portal/apply/:cycleId?", "routes/portal.apply.tsx"),
    route("portal/application", "routes/portal.application.tsx"),
    // Combined education + hiring application history (linked from the home).
    route("portal/applications", "routes/portal.applications.tsx"),
    route("portal/settings", "routes/portal.settings.tsx"),
    // The calendar, mounted for non-members: the same page as /calendar, read
    // and written without the lab's member/group directory (see
    // loadCalendarData's `portal` option).
    route("portal/calendar", "routes/portal.calendar.tsx"),
    // Education mirror for non-member Dartmouth students.
    route("portal/education", "routes/portal.education.tsx"),
    route("portal/education/:offeringId", "routes/portal.education.$offeringId.tsx"),
    route("portal/education/:offeringId/apply", "routes/portal.education.$offeringId.apply.tsx"),
    route("portal/education/:offeringId/hub", "routes/portal.education.$offeringId.hub.tsx"),
    route("portal/education/:offeringId/page/:pageId", "routes/portal.education.$offeringId.page.$pageId.tsx"),
    route("portal/education/:offeringId/file/:fileId", "routes/portal.education.$offeringId.file.$fileId.tsx"),
    route("portal/education/:offeringId/assignments/:assignmentId", "routes/portal.education.$offeringId.assignments.$assignmentId.tsx"),
    route("portal/education/:offeringId/journey", "routes/portal.education.$offeringId.journey.tsx"),
    route("portal/education/:offeringId/journey/:moduleId", "routes/portal.education.$offeringId.journey.$moduleId.tsx"),
    route("portal/*", "routes/portal.$.tsx", { id: "portal-not-found" }),
  ]),

  // Partner portal (external partner shell). Singular /partner =
  // partner-facing; plural /partners = the internal Core surface registered
  // in the member layout above.
  layout("partners/routes/partner-layout.tsx", [
    route("partner", "partners/routes/partner.home.tsx"),
    route("partner/apply", "partners/routes/partner.apply.tsx"),
    route("partner/applications/:id", "partners/routes/partner.applications.$id.tsx"),
    route("partner/applications/:id/sow", "partners/routes/partner.applications.$id.sow.tsx"),
    route(
      "partner/applications/:id/sign-contract",
      "partners/routes/partner.applications.$id.sign-contract.tsx",
    ),
    route("partner/documents", "partners/routes/partner.documents.tsx"),
    route("partner/settings", "partners/routes/partner.settings.tsx"),
    route("partner/projects/:id", "partners/routes/partner.projects.$id.tsx"),
    route("partner/projects/:id/pages/:pageId", "partners/routes/partner.projects.$id.pages.$pageId.tsx"),
    route("partner/survey/:projectPartnerId", "partners/routes/partner.survey.$projectPartnerId.tsx"),
    route("partner/*", "routes/portal.$.tsx", { id: "partner-not-found" }),
  ]),

  // Partner auth (no layout).
  route("partner/login", "partners/routes/partner.login.tsx"),
  route("partner/set-password", "partners/routes/partner.set-password.tsx"),
  route("partner/invite/:token", "partners/routes/partner.invite.$token.tsx"),
  route("partner/onboarding", "partners/routes/partner.onboarding.tsx"),

  // Authenticated member form fill (no layout), token-addressed. Every form
  // is filled while logged in — the submitter is always the session user, so
  // there's no name/email capture and submissions can drive StaffingPreference
  // / close the recipient's task.
  route("forms/fill/:token", "routes/forms.fill.$token.tsx"),
  route("api/forms/fill/:token", "routes/api.forms.fill.$token.ts"),
  route("api/forms/fill/:token/upload", "routes/api.forms.fill.$token.upload.ts"),
  route("api/forms/responses/:submissionId/edit", "forms/routes/api.forms.responses.$submissionId.edit.ts"),

  route("book/manage/:token", "booking/routes/book.manage.$token.tsx"),
  route("book/:handle", "booking/routes/book.$handle.tsx"),
  route("book/:handle/:slug", "booking/routes/book.$handle.$slug.tsx"),
  route("book/:handle/:slug/:image", "booking/routes/book.$handle.$slug.$image.ts"),
  route("api/booking-links", "booking/routes/api.booking-links.ts"),
  route("api/booking-links/bookings", "booking/routes/api.booking-links.bookings.ts"),
  route("api/booking-links/bookings/:bookingId/cancel", "booking/routes/api.booking-links.bookings.$bookingId.cancel.ts"),
  route("api/booking-links/:id", "booking/routes/api.booking-links.$id.ts"),
  route("api/booking-links/:id/actions", "booking/routes/api.booking-links.$id.actions.ts"),
  route("api/book/manage/:token", "booking/routes/api.book.manage.$token.ts"),
  route("api/book/manage/:token/slots", "booking/routes/api.book.manage.$token.slots.ts"),
  route("api/book/:handle", "booking/routes/api.book.$handle.ts"),
  route("api/book/:handle/:slug", "booking/routes/api.book.$handle.$slug.ts"),
  route("api/book/:handle/:slug/slots", "booking/routes/api.book.$handle.$slug.slots.ts"),
  route("api/book/:handle/:slug/hold", "booking/routes/api.book.$handle.$slug.hold.ts"),
  route("api/book/:handle/:slug/verify", "booking/routes/api.book.$handle.$slug.verify.ts"),
  route("api/book/:handle/:slug/resend", "booking/routes/api.book.$handle.$slug.resend.ts"),

  // Education certificates (no layout — portal users open these too; the PDF
  // is a resource route that streams a bare body).
  route("education/:offeringId/preview.png", "education/routes/education.$offeringId.preview-image.ts"),
  route("education/certificates/:certificateId", "education/routes/certificates.$certificateId.tsx"),
  route("education/certificates/:certificateId/pdf", "education/routes/certificates.$certificateId.pdf.ts"),

  // Session self-check-in (the projected QR / link target). Outside the member
  // layout on purpose: most students in a course are Dartmouth accounts with no
  // DALIMember row, and the layout's non-member gate bounces every path it
  // doesn't recognise to /portal — which is where a scan used to land. The route
  // gates itself on enrollment and renders its own full-screen card, so it needs
  // no shell.
  route("education/check-in/:sessionId", "education/routes/education.check-in.$sessionId.tsx"),

  // Application-event self-check-in (the projected QR target). Outside the
  // member layout for the same reason as education/check-in above: an
  // applicant has a Dartmouth login but no DALIMember row. No enrollment
  // gate here either — any authenticated user can check in.
  route("hiring/events/check-in/:eventId", "hiring/routes/events.check-in.$eventId.tsx"),

  // Public policy pages (no auth, no layout) — linked from the Google OAuth
  // consent screen, so they must load for an unauthenticated reviewer.
  route("privacy", "routes/privacy.tsx"),
  route("terms", "routes/terms.tsx"),

  // Public, shareable desktop download page (OS auto-detect). Not linked from
  // anywhere yet — reachable by direct URL.
  route("download", "routes/download.tsx"),

  route("alumni/welcome", "routes/alumni.welcome.tsx"),
  route("alumni/closet", "routes/alumni.closet.tsx"),
  route("alumni/lab", "routes/alumni.lab.tsx"),
  route("alumni/onboarding", "routes/alumni.onboarding.tsx"),
  route("alumni/invite/:token", "routes/alumni.invite.$token.tsx"),

  // Login / signup / onboarding (no layout)
  route("login", "routes/login.tsx"),
  route("signup", "routes/signup.tsx"),
  route("welcome", "routes/welcome.tsx"),
  route("login/dartmouth", "routes/login.dartmouth.tsx"),
  route("login/dartmouth/set-password", "routes/login.dartmouth.set-password.tsx"),
  route("dev-login", "routes/dev-login.ts"),
  route("dev-login-as", "routes/dev-login-as.ts"),
  route("logout", "routes/logout.tsx"),

  // Device pairing for the desktop and mobile apps; /link is where a signed-in user approves the code.
  route("auth/pair/start", "routes/auth.pair.start.ts"),
  route("auth/pair/approve", "routes/auth.pair.approve.ts"),
  route("auth/pair/poll", "routes/auth.pair.poll.ts"),
  route("auth/handoff", "routes/auth.handoff.ts"),
  route("link", "routes/link.tsx"),
  route("api/desktop/version", "routes/api.desktop.version.ts"),
  route("api/desktop/updated", "routes/api.desktop.updated.ts"),
  route("api/desktop/agenda", "routes/api.desktop.agenda.ts"),
  route("api/mobile/me", "routes/api.mobile.me.ts"),
  route("api/mobile/projects", "routes/api.mobile.projects.ts"),
  route("api/mobile/projects/:id", "routes/api.mobile.projects.$id.ts"),
  route("api/mobile/calendar", "routes/api.mobile.calendar.ts"),
  route("api/mobile/pass", "routes/api.mobile.pass.ts"),
  route("api/mobile/time", "routes/api.mobile.time.ts"),
  route("api/mobile/time/:id", "routes/api.mobile.time.$id.ts"),
  route("api/mobile/notes", "routes/api.mobile.notes.ts"),
  route("api/mobile/notes/:id", "routes/api.mobile.notes.$id.ts"),
  route("api/mobile/webview", "routes/api.mobile.webview.ts"),
  route("api/mobile/people", "routes/api.mobile.people.ts"),
  route("api/mobile/expenses/options", "routes/api.mobile.expenses.options.ts"),
  route("api/mobile/expenses/uploads", "routes/api.mobile.expenses.uploads.ts"),
  route("api/mobile/expenses", "routes/api.mobile.expenses.ts"),
  route("api/mobile/expenses/:id", "routes/api.mobile.expenses.$id.ts"),

  // OAuth endpoints (no layout)
  route("oauth/authorize", "routes/oauth.authorize.ts"),
  route("oauth/token", "routes/oauth.token.ts"),
  route("oauth/revoke", "routes/oauth.revoke.ts"),
  route("oauth/register", "routes/oauth.register.ts"),
  route("oauth/consent", "routes/oauth.consent.tsx"),
  route("oauth/calendar/google/start", "routes/oauth.calendar.google.start.ts"),
  route("integrations/calendar/google/callback", "routes/integrations.calendar.google.callback.ts"),
  route("oauth/mail/google/start", "routes/oauth.mail.google.start.ts"),

  // Apple Associated Domains — binds the desktop app to this origin for passkeys
  // (webcredentials). See the route file + desktop/src-tauri/entitlements.plist.
  route(".well-known/apple-app-site-association", "routes/well-known.apple-app-site-association.ts"),

  // MCP foundation (no layout)
  route(".well-known/oauth-authorization-server", "routes/well-known.oauth-authorization-server.ts"),
  route(
    ".well-known/oauth-protected-resource",
    "routes/well-known.oauth-protected-resource.ts",
    { id: "well-known.oauth-protected-resource" },
  ),
  route(
    ".well-known/oauth-protected-resource/mcp",
    "routes/well-known.oauth-protected-resource.ts",
    { id: "well-known.oauth-protected-resource.mcp" },
  ),
  route("mcp", "routes/mcp.ts"),

  // Authenticated API endpoints (no layout)
  route("users/:id", "members/routes/users.$id.ts"),

  // Global command-palette search (⌘K) — permission-scoped in the loader.
  route("api/search", "routes/api.search.ts"),
  route("api/portal/search", "routes/api.portal.search.ts"),

  // High scores for the tetris game on the week 5 home landing scene.
  route("api/landing/tetris-scores", "routes/api.landing.tetris-scores.ts"),
  // High scores for the tunnel run on the week 10 home landing scene.
  route("api/landing/tunnel-scores", "routes/api.landing.tunnel-scores.ts"),
  // High scores for the runner game on the error screens.
  route("api/dino-scores", "routes/api.dino-scores.ts"),
  // Alumni onboarding game: pixel avatar save + Tim's profile quest chat.
  route("api/alumni-game/avatar", "routes/api.alumni-game.avatar.ts"),
  route("api/alumni-game/store", "routes/api.alumni-game.store.ts"),
  route("api/alumni-game/draw", "routes/api.alumni-game.draw.ts"),
  route("api/alumni-game/quest", "routes/api.alumni-game.quest.ts"),
  route("api/alumni-game/presence", "routes/api.alumni-game.presence.ts"),
  route("api/alumni-game/board", "routes/api.alumni-game.board.ts"),
  route("api/alumni-game/boards", "routes/api.alumni-game.boards.ts"),
  route("api/alumni-game/greeting", "routes/api.alumni-game.greeting.ts"),
  route("api/alumni-game/guide", "routes/api.alumni-game.guide.ts"),

  // Activities (specs/archive/activities.md): the time-boxed "mode" layer — the
  // onboarding scavenger hunt is mechanic #1. This endpoint feeds the shell's
  // activity modal (progress + leaderboard on GET; code submit on POST); the
  // modal floats over whatever page the member is exploring, so there is no
  // navigable surface page. Authored in Admin → Activities.
  route("api/activities/:id", "routes/api.activities.$id.ts"),
  route("api/activities/:id/spots/:spot", "routes/api.activities.$id.spots.$spot.ts"),
  // Live push for the surface modal (leaderboard/progress) — see §7.6.
  route("api/activities/:id/stream", "routes/api.activities.$id.stream.ts"),

  // Domain & member management API
  route("api/domains", "admin/routes/api.domains.ts"),
  route("api/domains/:domainId", "admin/routes/api.domains.$domainId.ts"),
  route("api/domains/:domainId/leads", "admin/routes/api.domains.$domainId.leads.ts"),
  route("api/members", "admin/routes/api.members.ts"),
  route("api/members/:memberId/roles", "admin/routes/api.members.$memberId.roles.ts"),
  route("api/members/:id/resume", "routes/api.members.$id.resume.ts"),

  // Groups (admin) and notifications (per-user + admin send)
  route("api/groups", "admin/routes/api.groups.ts"),
  route("api/groups/:groupId", "admin/routes/api.groups.$groupId.ts"),
  route("api/tour/complete", "routes/api.tour.complete.ts"),
  route("api/timezone/update", "routes/api.timezone.update.ts"),
  route("api/feedback/posts", "routes/api.feedback.posts.ts"),
  route("api/opportunities/posts", "community/routes/api.opportunities.posts.ts"),
  route("api/opportunities/resolve-link", "community/routes/api.opportunities.resolve-link.ts"),
  route("api/custom-emoji", "routes/api.custom-emoji.ts"),
  route("api/announcements/sent", "routes/api.announcements.sent.ts"),
  route("api/coffee-chats/waiting", "routes/api.coffee-chats.waiting.ts"),
  route("api/notifications", "routes/api.notifications.ts"),
  route("api/my-tasks", "routes/api.my-tasks.ts"),
  route("api/notifications/stream", "routes/api.notifications.stream.ts"),
  route("api/presence/statuses", "routes/api.presence.statuses.ts"),
  route("api/presence/hide-activity", "routes/api.presence.hide-activity.ts"),
  route("api/desktop-hint/dismiss", "routes/api.desktop-hint.dismiss.ts"),
  route("api/notifications/send", "admin/routes/api.notifications.send.ts"),
  route("api/notifications/:id/read", "routes/api.notifications.$id.read.ts"),
  route("api/notifications/:id/rsvp", "routes/api.notifications.$id.rsvp.ts"),
  route("api/notifications/:id/class-action", "routes/api.notifications.$id.class-action.ts"),

  // Background jobs: admin controls + the manual tick trigger (secret header
  // or admin session; the in-process 60s interval is the primary driver).
  route("api/jobs/:name", "admin/routes/api.jobs.$name.ts"),
  route("api/admin/attention", "admin/routes/api.admin.attention.ts"),
  route("api/paperwork/count", "paperwork/routes/api.paperwork.count.ts"),
  route("api/expenses/review-count", "expenses/routes/api.expenses.review-count.ts"),
  route("api/core/term-forms", "core/routes/api.core.term-forms.ts"),
  route("api/core/term-forms/count", "core/routes/api.core.term-forms.count.ts"),
  route("api/core/agreements/count", "signing/routes/api.core.agreements.count.ts"),
  route("api/feature-flags/:key", "admin/routes/api.feature-flags.$key.ts"),
  route("api/infra/action", "admin/routes/api.infra.action.ts"),
  route("api/infra/config", "admin/routes/api.infra.config.ts"),
  route("api/infra/console", "admin/routes/api.infra.console.ts"),
  route("api/infra/fly-org", "admin/routes/api.infra.fly-org.ts"),
  route("api/infra/setup", "admin/routes/api.infra.setup.ts"),
  route("api/infra/registry", "admin/routes/api.infra.registry.ts"),
  route("internal/jobs/tick", "jobs/routes/internal.jobs.tick.ts"),

  // Public site API — the read surface dali.website renders from, under /api/v1/public.
  // No member session: a public_site service-account key authorizes it, called
  // server-to-server by the website, never from a browser. Each handler
  // serves a deliberately narrow projection; see app/public-api/lib.
  route("api/v1/public/projects", "public-api/routes/api.v1.public.projects.ts"),
  route("api/v1/public/projects/:id", "public-api/routes/api.v1.public.projects.$id.ts"),
  route("api/v1/public/team", "public-api/routes/api.v1.public.team.ts"),
  route("api/v1/public/offerings", "public-api/routes/api.v1.public.offerings.ts"),
  route(
    "api/v1/public/application-cycle",
    "public-api/routes/api.v1.public.application-cycle.ts",
  ),
  route("api/v1/public/media", "public-api/routes/api.v1.public.media.ts"),
  route("api/v1/public/blogs", "public-api/routes/api.v1.public.blogs.ts"),
  route("api/v1/public/blogs/:id", "public-api/routes/api.v1.public.blogs.$id.ts"),
  // The one write: the website's support plan finder asks to email partners@.
  route(
    "api/v1/public/partner-meeting-requests",
    "public-api/routes/api.v1.public.partner-meeting-requests.ts",
  ),

  // Developer API: personal and service-account keys, same tools as /mcp (keys never work there).
  route("api/v1/tools", "routes/api.v1.tools.ts"),
  route("api/v1/tools/:name", "routes/api.v1.tools.$name.ts"),
  route("api/v1/events", "routes/api.v1.events.ts"),

  route("expenses/upload", "expenses/routes/expenses.upload.ts"),
  route("expenses/export", "expenses/routes/expenses.export.ts"),
  route("expenses/receipts/:receiptId", "expenses/routes/expenses.receipt.ts"),
  route("api/attendance/feed", "routes/api.attendance.feed.ts"),

  // Scheduled meetings
  route("api/scheduled-meetings", "calendar/routes/api.scheduled-meetings.ts"),
  route("api/scheduled-meetings/:id/update", "calendar/routes/api.scheduled-meetings.$id.update.ts"),
  route("api/scheduled-meetings/:id/edit-context", "calendar/routes/api.scheduled-meetings.$id.edit-context.ts"),
  route("api/scheduled-meetings/:id/edit-access", "calendar/routes/api.scheduled-meetings.$id.edit-access.ts"),
  route("api/scheduled-meetings/:id/attendees", "calendar/routes/api.scheduled-meetings.$id.attendees.ts"),
  route("api/scheduled-meetings/:id/cancel", "calendar/routes/api.scheduled-meetings.$id.cancel.ts"),
  route("api/scheduled-meetings/:id/notes", "calendar/routes/api.scheduled-meetings.$id.notes.ts"),
  route("api/scheduled-meetings/:id/end-series", "calendar/routes/api.scheduled-meetings.$id.end-series.ts"),
  route("api/scheduled-meetings/:id/attendance", "calendar/routes/api.scheduled-meetings.$id.attendance.ts"),
  route("api/scheduled-meetings/:id/attendance-prompt", "calendar/routes/api.scheduled-meetings.$id.attendance-prompt.ts"),
  route("api/scheduled-meetings/:id/attendance-stream", "calendar/routes/api.scheduled-meetings.$id.attendance-stream.ts"),
  route("api/scheduled-meetings/:id/requests", "calendar/routes/api.scheduled-meetings.$id.requests.ts"),
  route(
    "api/scheduled-meetings/:id/requests/:requestId/decision",
    "calendar/routes/api.scheduled-meetings.$id.requests.$requestId.decision.ts",
  ),
  route("api/scheduled-meetings/:id/notebook", "calendar/routes/api.scheduled-meetings.$id.notebook.ts"),
  route("api/scheduled-meetings/:id/check-in", "calendar/routes/api.scheduled-meetings.$id.check-in.ts"),
  route("api/scheduled-meetings/:id/propose-time", "calendar/routes/api.scheduled-meetings.$id.propose-time.ts"),
  route("api/scheduled-meetings/:id/proposal", "calendar/routes/api.scheduled-meetings.$id.proposal.ts"),
  // Wallet-pass scan check-in: an operator scans a member's pass to mark them
  // present (inverse of self-check-in; the member is taken from the pass token).
  route(
    "api/scheduled-meetings/:id/scan-attendee",
    "calendar/routes/api.scheduled-meetings.$id.scan-attendee.ts",
  ),
  // Rooms: member booking + the door display (its own bearer token, see
  // app/lib/room-display.server.ts).
  route("api/rooms", "rooms/routes/api.rooms.ts"),
  route("api/rooms/:id/schedule", "rooms/routes/api.rooms.$id.schedule.ts"),
  route("api/rooms/:id/bookings", "rooms/routes/api.rooms.$id.bookings.ts"),
  route("api/room-bookings/:id", "rooms/routes/api.room-bookings.$id.ts"),
  route("api/room-bookings/:id/cancel", "rooms/routes/api.room-bookings.$id.cancel.ts"),
  route("api/alumni-roster", "alumni/routes/api.alumni-roster.ts"),
  route("api/alumni-outreach", "alumni/routes/api.alumni-outreach.ts"),
  route("api/room-display/activate", "rooms/routes/api.room-display.activate.ts"),
  route("api/room-display/schedule", "rooms/routes/api.room-display.schedule.ts"),
  route("api/room-display/book", "rooms/routes/api.room-display.book.ts"),
  route("api/room-display/scan", "rooms/routes/api.room-display.scan.ts"),
  route("api/room-display/bookings/:id", "rooms/routes/api.room-display.bookings.$id.ts"),
  // Organizer/Core PDF of the self-check-in QR (print / project at the event).
  route(
    "api/scheduled-meetings/:id/check-in-qr.pdf",
    "calendar/routes/api.scheduled-meetings.$id.check-in-qr.pdf.ts",
  ),
  // Wallet membership pass: download the signed .pkpass (Apple) or a
  // save-to-Google-Wallet link, each for the current user only.
  route("api/wallet/apple/pass", "wallet/routes/api.wallet.apple.pass.ts"),
  route("api/wallet/google/save-url", "wallet/routes/api.wallet.google.save-url.ts"),
  // Apple PassKit web service (pass updates): Apple calls these on the pass's
  // baked-in webServiceURL (<API_BASE_URL>/api/wallet/apple) to register a
  // device for push, list serials updated since a tag, fetch the latest pass,
  // and post diagnostics. Enables silent pass updates for already-downloaded
  // passes. See app/lib/wallet-apns.server.ts for the push side.
  route(
    "api/wallet/apple/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber",
    "wallet/routes/api.wallet.apple.v1.device-registration.ts",
  ),
  route(
    "api/wallet/apple/v1/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier",
    "wallet/routes/api.wallet.apple.v1.device-serials.ts",
  ),
  route(
    "api/wallet/apple/v1/passes/:passTypeIdentifier/:serialNumber",
    "wallet/routes/api.wallet.apple.v1.pass.ts",
  ),
  route("api/wallet/apple/v1/log", "wallet/routes/api.wallet.apple.v1.log.ts"),
  route("api/calendar/group-availability", "calendar/routes/api.calendar.group-availability.ts"),
  route("api/calendar/search", "calendar/routes/api.calendar.search.ts"),
  route("api/scheduling-data", "calendar/routes/api.scheduling-data.ts"),
  route("api/calendar/participants", "calendar/routes/api.calendar.participants.ts"),
  route("api/timetable/courses", "calendar/routes/api.timetable.courses.ts"),
  // JobX browser extension export — see jobx-extension/README.md.
  route("api/timesheets/export", "routes/api.timesheets.export.ts"),

  // Slack bot (webhook receivers; signature-verified, no auth middleware)
  route("api/slack/events", "slack/routes/api.slack.events.ts"),
  route("api/slack/interactivity", "slack/routes/api.slack.interactivity.ts"),

  // GitHub webhook (signature-verified). Mirrors issue events back into linked
  // tasks (close → Done, reopen → InProgress, assignee + comment sync).
  route("api/webhooks/github", "projects/routes/api.webhooks.github.ts"),

  // Staffing input (bids / intent to work) is collected exclusively through
  // bound forms at /forms/fill/:token — there are no direct submit endpoints.

  // Staffing board (always open; one cycle per term, auto-created on view)
  route("api/chart-strings/grants", "projects/routes/api.chart-strings.grants.ts"),
  route("api/chart-strings/lab-lines", "projects/routes/api.chart-strings.lab-lines.ts"),
  route("api/chart-strings/check", "projects/routes/api.chart-strings.check.ts"),
  route("api/staffing/assign", "projects/routes/api.staffing.assign.ts"),
  route("api/staffing/finalize", "projects/routes/api.staffing.finalize.ts"),
  route("api/staffing/finalize-all", "projects/routes/api.staffing.finalize-all.ts"),
  route("api/staffing/possible-hire/accept", "projects/routes/api.staffing.possible-hire.accept.ts"),
  route("api/staffing/term-channel", "projects/routes/api.staffing.term-channel.ts"),
  route("api/staffing/sync-teams", "projects/routes/api.staffing.sync-teams.ts"),
  route("api/staffing/board-member", "projects/routes/api.staffing.board-member.ts"),
  route("api/staffing/responses", "projects/routes/api.staffing.responses.ts"),
  route("api/staffing/events", "projects/routes/api.staffing.events.ts"),
  route("api/staffing/reorder", "projects/routes/api.staffing.reorder.ts"),
  route("api/staffing/mentor-role", "projects/routes/api.staffing.mentor-role.ts"),
  route("api/staffing/external-mentor", "projects/routes/api.staffing.external-mentor.ts"),
  route("api/staffing/eligibility", "projects/routes/api.staffing.eligibility.ts"),

  // Core-only level correction for an already-finalized ProjectAssignment.
  route(
    "api/projects/assignments/:id/level",
    "projects/routes/api.assignment-level.ts",
  ),

  // Project task board
  route("api/projects/:id", "projects/routes/api.projects.$id.ts"),
  route("api/projects/:id/tasks", "projects/routes/api.projects.$id.tasks.ts"),
  route("api/projects/:id/tasks/bulk", "projects/routes/api.projects.$id.tasks.bulk.ts"),
  route(
    "api/projects/:id/tasks/archive",
    "projects/routes/api.projects.$id.tasks.archive.ts",
  ),
  route("api/task-options", "projects/routes/api.task-options.ts"),
  route("api/tasks/:id/move", "projects/routes/api.tasks.$id.move.ts"),
  route("api/tasks/:id/nudge", "projects/routes/api.tasks.$id.nudge.ts"),
  route("api/tasks/:id/attention-ack", "projects/routes/api.tasks.$id.attention-ack.ts"),
  route("api/tasks/:id/undo-auto-close", "projects/routes/api.tasks.$id.undo-auto-close.ts"),
  route("api/tasks/:id/view", "projects/routes/api.tasks.$id.view.ts"),
  route("api/tasks/:id/comments", "projects/routes/api.tasks.$id.comments.ts"),
  route("api/tasks/:id/github", "projects/routes/api.tasks.$id.github.ts"),
  route("api/tasks/:id/files", "projects/routes/api.tasks.$id.files.ts"),
  route("api/tasks/:id", "projects/routes/api.tasks.$id.ts"),

  // Project epics & stories
  route("api/projects/:id/epics", "projects/routes/api.projects.$id.epics.ts"),
  route("api/projects/:id/epics/reorder", "projects/routes/api.projects.$id.epics.reorder.ts"),
  route("api/projects/:id/epics/carryover", "projects/routes/api.projects.$id.epics.carryover.ts"),
  route("api/projects/:id/milestone-checks", "projects/routes/api.projects.$id.milestone-checks.ts"),
  route("api/epics/:id", "projects/routes/api.epics.$id.ts"),
  route(
    "api/epics/:id/description-doc",
    "projects/routes/api.epics.$id.description-doc.ts",
  ),
  route("api/epics/:id/stories", "projects/routes/api.epics.$id.stories.ts"),
  route("api/epics/:id/stories/reorder", "projects/routes/api.epics.$id.stories.reorder.ts"),
  route("api/stories/:id/checklist", "projects/routes/api.stories.$id.checklist.ts"),
  route("api/stories/:id/comments", "projects/routes/api.stories.$id.comments.ts"),
  route("api/stories/:id", "projects/routes/api.stories.$id.ts"),
  route("api/story-comments/:id", "projects/routes/api.story-comments.$id.ts"),
  route("api/epics/:id/comments", "projects/routes/api.epics.$id.comments.ts"),
  route("api/epic-comments/:id", "projects/routes/api.epic-comments.$id.ts"),
  route("api/projects/:id/sprint-settings", "projects/routes/api.projects.$id.sprint-settings.ts"),

  // Project documents (collab Pages scoped to the project)
  route("api/projects/:id/documents", "projects/routes/api.projects.$id.documents.ts"),
  // Education offering documents (collab Pages scoped to the EducationOffering workspace)
  route("api/education/:offeringId/documents", "education/routes/api.education.$offeringId.documents.ts"),
  // Education offering files (uploaded S3-backed materials, mirrors api/projects/:id/files)
  route("api/education/:offeringId/files", "education/routes/api.education.$offeringId.files.ts"),
  // Session self-check-in: an enrolled student marks themselves present by
  // scanning the projected QR (the user is taken from their own session).
  route(
    "api/education/sessions/:sessionId/check-in",
    "education/routes/api.education.sessions.$sessionId.check-in.ts",
  ),
  // EMS room booking extension (ems-extension/): bookable records by source kind
  route("api/ems/extension.zip", "ems/routes/api.ems.extension-zip.ts"),
  route("api/ems/sources/:kind", "ems/routes/api.ems.sources.$kind.ts"),
  route("api/ems/sources/:kind/:id", "ems/routes/api.ems.sources.$kind.$id.ts"),
  route("api/ems/sources/:kind/:id/bookings", "ems/routes/api.ems.sources.$kind.$id.bookings.ts"),
  // Lab-wide documents (collab Pages scoped to the Lab workspace)
  route("api/lab-documents", "routes/api.lab-documents.ts"),
  route("api/documents/emojis", "projects/routes/api.documents.emojis.ts"),
  route("api/documents/:id", "projects/routes/api.documents.$id.ts"),
  route("api/documents/:pageId/panel", "routes/api.documents.$pageId.panel.ts"),
  route("api/slides/:pageId/live", "routes/api.slides.$pageId.live.ts"),
  route("api/slides/:pageId/live/stream", "routes/api.slides.$pageId.live.stream.ts"),
  route("api/slide-templates", "routes/api.slide-templates.ts"),
  route("api/slide-templates/:id", "routes/api.slide-templates.$id.ts"),
  route("api/slides/:pageId/from-template", "routes/api.slides.$pageId.from-template.ts"),
  route("api/slides/:pageId/polls", "routes/api.slides.$pageId.polls.ts"),
  route("api/slides/:pageId/polls/stream", "routes/api.slides.$pageId.polls.stream.ts"),
  route("api/slides/:pageId/reactions", "routes/api.slides.$pageId.reactions.ts"),
  route("api/slides/:pageId/reactions/stream", "routes/api.slides.$pageId.reactions.stream.ts"),
  route("api/notebooks", "routes/api.notebooks.ts"),
  route("api/notebooks/default", "routes/api.notebooks.default.ts"),
  route("api/notebooks/mentorship-pair", "routes/api.notebooks.mentorship-pair.ts"),
  route("api/notebooks/:id", "routes/api.notebooks.$id.ts"),
  route("api/pages/:id/meeting", "routes/api.pages.$id.meeting.ts"),
  route("api/pages/:id/date", "routes/api.pages.$id.date.ts"),
  route("api/pages/:id/partner-visible", "projects/routes/api.pages.$id.partner-visible.ts"),
  route("api/pages/:id/public-visible", "projects/routes/api.pages.$id.public-visible.ts"),

  // Personal notes (Member-workspace pages) — every write goes through one
  // intent-dispatched route; read access is enforced in personal-notes.server.
  route("api/notes", "members/routes/api.notes.ts"),
  route("api/pages/:id/pin", "projects/routes/api.pages.$id.pin.ts"),
  route("api/pages/:id/move", "projects/routes/api.pages.$id.move.ts"),
  route("api/pages/:id/duplicate", "routes/api.pages.$id.duplicate.ts"),
  route("api/pages/:id/share", "routes/api.pages.$id.share.ts"),
  route("api/pages/:id/favorite", "routes/api.pages.$id.favorite.ts"),
  route("api/favorites", "routes/api.favorites.ts"),
  route("api/favorites/route", "routes/api.favorites.route.ts"),
  route("api/favorites/reorder", "routes/api.favorites.reorder.ts"),
  route("api/move-destinations", "routes/api.move-destinations.ts"),
  route("api/drive/destinations", "routes/api.drive.destinations.ts"),
  route("api/upcoming-meetings", "routes/api.upcoming-meetings.ts"),
  // Drive unified tree: move for every item type, through the one item service.
  route("api/drive/move", "routes/api.drive.move.ts"),
  // Drive unified file upload: scope-agnostic file registration and name check (Lab, My Drive, project or course).
  route("api/drive/files", "routes/api.drive.files.ts"),
  route("api/drive/items", "routes/api.drive.items.ts"),
  route("api/drive/copy", "routes/api.drive.copy.ts"),
  route("api/drive/home", "routes/api.drive.home.ts"),
  route("api/drive/home-search", "routes/api.drive.home-search.ts"),
  route("api/drive/past", "routes/api.drive.past.ts"),
  route("api/drive/space", "routes/api.drive.space.ts"),
  route("api/drive/download", "routes/api.drive.download.ts"),
  route("api/drive/preview", "routes/api.drive.preview.ts"),
  route("api/drive/search", "routes/api.drive.search.ts"),
  route("api/drive/scope", "routes/api.drive.scope.ts"),
  // Drive Trash: list/restore/purge archived items (docs, files, forms).
  route("api/drive/trash", "routes/api.drive.trash.ts"),
  route("api/pages/:id/template", "routes/api.pages.$id.template.ts"),
  route("api/pages/:id/typography", "routes/api.pages.$id.typography.ts"),
  route("api/page-templates", "routes/api.page-templates.ts"),
  route("api/page-templates/:id/blocks", "routes/api.page-templates.$id.blocks.ts"),

  // Project files (standalone uploads with versions)
  route("api/projects/:id/files", "projects/routes/api.projects.$id.files.ts"),
  route("api/files/:id", "projects/routes/api.files.$id.ts"),
  route("api/files/:id/download", "projects/routes/api.files.$id.download.ts"),
  route("api/files/:id/partner-visible", "projects/routes/api.files.$id.partner-visible.ts"),
  route("api/files/:id/share", "routes/api.files.$id.share.ts"),

  // Lab-wide document/file tags
  route("api/doctags", "routes/api.doctags.ts"),
  route("api/doctags/apply", "routes/api.doctags.apply.ts"),

  // Comments + inline annotations on documents and files
  route("api/comments", "routes/api.comments.ts"),
  route("api/comments/:id", "routes/api.comments.$id.ts"),
  // SSE stream: pushes a `change` nudge when comments mutate for a doc page.
  route("api/comments/:pageId/stream", "routes/api.comments.$pageId.stream.ts"),

  // Batch user resolver — used by comments rail / presence avatars.
  route("api/users/resolve", "routes/api.users.resolve.ts"),

  // Per-page documentation guides + the member search that backs @-mentions
  route("api/mentions/search", "routes/api.mentions.search.ts"),
  route("api/mentions/card", "routes/api.mentions.card.ts"),
  route("api/custom-hires", "routes/api.custom-hires.ts"),
  route("api/mentions/pages", "routes/api.mentions.pages.ts"),
  route("api/mentions/pages/resolve", "routes/api.mentions.pages.resolve.ts"),

  // Document export (server-rendered PDF / Word)
  route("documents/:pageId/export", "routes/documents.$pageId.export.ts"),
  route("documents/:pageId/import", "routes/documents.$pageId.import.ts"),
  route("slides/:pageId/export.pptx", "routes/slides.$pageId.export-pptx.ts"),

  // Public read-only render for "Anyone with the link" documents — registered
  // OUTSIDE the app-shell layout so an unauthenticated visitor can read it. The
  // shell gate routes anon visitors of /documents/:pageId here for public docs.
  route("documents/:pageId/public", "routes/documents.$pageId.public.tsx"),
  route("documents/:pageId/preview.png", "routes/documents.$pageId.preview-image.ts"),

  // Payroll CSV export (resource route — registered OUTSIDE the app layout so
  // the Response streams as a bare CSV body, not wrapped in an HTML shell).
  route("admin/payroll-export.csv", "admin/routes/admin.payroll-export.csv.ts"),

  // Form responses CSV export (resource route — same bare-body reasoning).
  route("forms/responses/:formId/export.csv", "forms/routes/forms.responses.$formId.export.csv.ts"),
  route("core/board-export.csv", "core/routes/core.board-export.csv.ts"),

  // Payroll reconcile — upload (multipart action) + per-view CSV export.
  // Resource routes registered OUTSIDE the app layout (bare bodies, no shell).
  route("admin/payroll/upload", "admin/routes/admin.payroll.upload.ts"),
  route("admin/payroll/budget", "admin/routes/admin.payroll.budget.ts"),
  route("admin/payroll.csv", "admin/routes/admin.payroll.csv.ts"),

  // Partner application status (board drag-and-drop) + domain scope
  // JSON create path for the board modal's create mode (see the form-based
  // create intent on core.partners.tsx for the list view's twin).
  route("api/partner-applications", "partners/routes/api.partner-applications.ts"),
  route("api/partner-activity", "partners/routes/api.partner-activity.ts"),
  route("api/partner-applications/:id/move", "partners/routes/api.partner-applications.$id.move.ts"),
  route("api/partner-applications/:id/status", "partners/routes/api.partner-applications.$id.status.ts"),
  route("api/partner-applications/:id/domains", "partners/routes/api.partner-applications.$id.domains.ts"),
  // PartnerApplicationModal's data load (GET).
  route("api/partner-applications/:id", "partners/routes/api.partner-applications.$id.ts"),
  route("api/partner-applications/:id/contract.pdf", "partners/routes/api.partner-applications.$id.contract-pdf.ts"),
  route("api/partner-application-domains/:id", "partners/routes/api.partner-application-domains.$id.ts"),
  route(
    "api/partner-contacts/:id/email-thread/:indexId",
    "partners/routes/api.partner-contacts.$id.email-thread.$indexId.ts",
  ),
  // Scheduling: Core links a real ScheduledMeeting to an application, and
  // responds to a partner's self-service meeting request.
  route(
    "api/partner-applications/:id/meetings/link",
    "partners/routes/api.partner-applications.$id.meetings.link.ts",
  ),
  route(
    "api/partner-meeting-requests/:id",
    "partners/routes/api.partner-meeting-requests.$id.ts",
  ),
  // Scheduling: the partner portal's real-availability grid + request submit.
  route("api/partner/availability", "partners/routes/api.partner.availability.ts"),
  route("api/partner/meeting-requests", "partners/routes/api.partner.meeting-requests.ts"),
  route("api/partner-directory.csv", "partners/routes/api.partner-directory.csv.ts"),


  // Hiring API — cycles, scheduling, applications, reviews, decisions, interviews, delibs
  route("api/hiring/cycles/:cycleId/status", "hiring/routes/api.cycles.$cycleId.status.ts"),
  route("api/hiring/cycles/:cycleId/accept-after-cycle", "hiring/routes/api.cycles.$cycleId.accept-after-cycle.ts"),
  route("api/hiring/cycles/:cycleId/interview-config", "hiring/routes/api.cycles.$cycleId.interview-config.ts"),
  route("api/hiring/cycles/:cycleId/reviewers", "hiring/routes/api.cycles.$cycleId.reviewers.ts"),
  route("api/hiring/cycles/:cycleId/reviewers/:reviewerId", "hiring/routes/api.cycles.$cycleId.reviewers.$reviewerId.ts"),
  route("api/hiring/cycles/:cycleId/my-interviews", "hiring/routes/api.cycles.$cycleId.my-interviews.ts"),
  route("api/hiring/cycles/:cycleId/my-interviews/:interviewId/decline", "hiring/routes/api.cycles.$cycleId.my-interviews.$interviewId.decline.ts"),
  route("api/hiring/cycles/:cycleId/available-slots", "hiring/routes/api.cycles.$cycleId.available-slots.ts"),
  route("api/hiring/cycles/:cycleId/interviews", "hiring/routes/api.cycles.$cycleId.interviews.ts"),
  route("api/hiring/cycles/:cycleId/interviewers", "hiring/routes/api.cycles.$cycleId.interviewers.ts"),
  route("api/hiring/cycles/:cycleId/coverage", "hiring/routes/api.cycles.$cycleId.coverage.ts"),
  route("api/hiring/cycles/:cycleId/delibs", "hiring/routes/api.cycles.$cycleId.delibs.ts"),
  route("api/hiring/cycles/:cycleId/delibs/events", "hiring/routes/api.cycles.$cycleId.delibs.events.ts"),
  route("api/hiring/cycles/:cycleId/domains/:domainId/auto-assign", "hiring/routes/api.cycles.$cycleId.domains.$domainId.auto-assign.ts"),
  route("api/hiring/cycles/:cycleId/confidentiality/sign", "signing/routes/api.hiring.cycles.$cycleId.confidentiality.sign.ts"),

  // Application events (help hours, socials, info sessions).
  route("api/hiring/cycles/:cycleId/events", "hiring/routes/api.cycles.$cycleId.events.ts"),
  route("api/hiring/events/:eventId", "hiring/routes/api.events.$eventId.ts"),
  route("api/hiring/events/:eventId/check-in", "hiring/routes/api.events.$eventId.check-in.ts"),
  route("api/hiring/events/:eventId/check-in-qr.pdf", "hiring/routes/api.events.$eventId.check-in-qr.pdf.ts"),

  route("api/hiring/my-interview", "hiring/routes/api.my-interview.ts"),
  route("api/hiring/my-interview/cancel", "hiring/routes/api.my-interview.cancel.ts"),
  route("api/hiring/my-interview/reschedule", "hiring/routes/api.my-interview.reschedule.ts"),

  route(
    "api/hiring/applications/:id/answer/:source/:questionKey/:index/:name",
    "hiring/routes/api.applications.$id.answer.$source.$questionKey.$index.$name.ts",
  ),
  route("api/hiring/applications/:id/email-thread/:indexId", "hiring/routes/api.applications.$id.email-thread.$indexId.ts"),

  route("api/hiring/domain-applications/:id/decisions", "hiring/routes/api.domain-applications.$id.decisions.ts"),
  route("api/hiring/domain-applications/:id/reviews", "hiring/routes/api.domain-applications.$id.reviews.ts"),
  route("api/hiring/domain-applications/:id/full-context", "hiring/routes/api.domain-applications.$id.full-context.ts"),
  route("api/hiring/domain-applications/:id/schedule-interview", "hiring/routes/api.domain-applications.$id.schedule-interview.ts"),
  route("api/hiring/domain-applications/:id/resend-invite", "hiring/routes/api.domain-applications.$id.resend-invite.ts"),
  route("api/hiring/domain-applications/:id/reopen-scheduling", "hiring/routes/api.domain-applications.$id.reopen-scheduling.ts"),
  route("api/hiring/domain-applications/:id/feedback-request", "hiring/routes/api.domain-applications.$id.feedback-request.ts"),
  route("api/hiring/cycles/:cycleId/feedback-requests", "hiring/routes/api.cycles.$cycleId.feedback-requests.ts"),
  route("api/hiring/feedback-requests/:id/answer", "hiring/routes/api.feedback-requests.$id.answer.ts"),

  route("api/hiring/reviews/:id", "hiring/routes/api.reviews.$id.ts"),
  route("api/hiring/reviews/:id/submit", "hiring/routes/api.reviews.$id.submit.ts"),
  route("api/hiring/reviews/:id/unsubmit", "hiring/routes/api.reviews.$id.unsubmit.ts"),

  route("api/hiring/decisions/:id/finalize", "hiring/routes/api.decisions.$id.finalize.ts"),
  route("api/hiring/decisions/:id/release", "hiring/routes/api.decisions.$id.release.ts"),
  route("api/hiring/decisions/:id/start-term", "hiring/routes/api.decisions.$id.start-term.ts"),

  route("api/hiring/waitlist", "hiring/routes/api.waitlist.ts"),
  route("api/hiring/waitlist/reorder", "hiring/routes/api.waitlist.reorder.ts"),
  route("api/hiring/waitlist/remove-all", "hiring/routes/api.waitlist.remove-all.ts"),
  route("api/hiring/waitlist/:domainApplicationId/accept", "hiring/routes/api.waitlist.$domainApplicationId.accept.ts"),
  route("api/hiring/waitlist/:domainApplicationId/remove", "hiring/routes/api.waitlist.$domainApplicationId.remove.ts"),

  route("api/hiring/interviews/:id/complete", "hiring/routes/api.interviews.$id.complete.ts"),
  route("api/hiring/interviews/:id/reassign", "hiring/routes/api.interviews.$id.reassign.ts"),
  route("api/hiring/interviews/:id/cancel", "hiring/routes/api.interviews.$id.cancel.ts"),

  route("api/hiring/delibs/:id", "hiring/routes/api.delibs.$id.ts"),
  route("api/hiring/delibs/:id/moves", "hiring/routes/api.delibs.$id.moves.ts"),


  // Google calendar (cross-cutting — used by hiring scheduling)
  route("api/google-calendar/busy", "calendar/routes/api.google-calendar.busy.ts"),

  route("api/hiring/interviews/:id/location", "hiring/routes/api.interviews.$id.location.ts"),

  // S3 file upload
  route("api/upload/presign", "routes/api.upload.presign.ts"),
  route("api/slides/import-link", "routes/api.slides.import-link.ts"),
  route("api/banners/active", "core/routes/api.banners.active.ts"),
  route("api/banners/:bannerId/event", "core/routes/api.banners.$bannerId.event.ts"),
  route("api/upload/url", "routes/api.upload.url.ts"),
  route("api/upload/raw", "routes/api.upload.raw.ts"),
  route("api/whiteboard/image", "routes/api.whiteboard.image.ts"),

  // Gmail OAuth one-time authorization
  route("admin/authorize-gmail", "routes/admin.authorize-gmail.ts"),
  route("admin/authorize-gmail/callback", "routes/admin.authorize-gmail.callback.ts"),

  // BetterAuth admin impersonation.
  route("admin/impersonate", "routes/admin.impersonate.ts"),
  route("admin/stop-impersonating", "routes/admin.stop-impersonating.ts"),

  // Email sending
  route("api/email/send", "routes/api.email.send.ts"),

  // Submission URL checking
  route("api/check-url", "routes/api.check-url.ts"),

  // Audit logs (admin)
  route("api/audit-logs", "admin/routes/api.audit-logs.ts"),

  // Site analytics (client error beacon)
  route("api/analytics/error", "routes/api.analytics.error.ts"),
  route("api/analytics/pageview", "routes/api.analytics.pageview.ts"),

  // Collaborative editing version history
  route("api/collab/versions", "routes/api.collab.versions.ts"),
  route("api/collab/versions/:id", "routes/api.collab.versions.$id.ts"),

  // Mentorship API — weekly notes, templates, mentor↔mentee pairs.
  route("api/mentorship/notes", "mentorship/routes/api.mentorship.notes.ts"),
  route("api/mentorship/notes/:id", "mentorship/routes/api.mentorship.notes.$id.ts"),
  route("api/mentorship/count", "mentorship/routes/api.mentorship.count.ts"),
  route("api/mentorship/nudge", "mentorship/routes/api.mentorship.nudge.ts"),
  route("api/mentorship/templates", "mentorship/routes/api.mentorship.templates.ts"),
  route("api/mentorship/templates/:id", "mentorship/routes/api.mentorship.templates.$id.ts"),
  route("api/mentorship/pairs", "mentorship/routes/api.mentorship.pairs.ts"),
  route("api/mentorship/roster", "mentorship/routes/api.mentorship.roster.ts"),

  // AI document-writing assistant — requires an AI provider key to be active
  // (ANTHROPIC_API_KEY, or DARTMOUTH_CHAT_API_KEY for the Dartmouth Chat gateway).
  route("api/ai/doc", "routes/api.ai.doc.ts"),
  route("api/ai/doc/blocknote", "routes/api.ai.doc.blocknote.ts"),
  route("api/ask", "routes/api.ask.ts"),
  route("api/ask/starters", "routes/api.ask.starters.ts"),
  route("api/help/pages", "routes/api.help.pages.ts"),
  route("api/help/articles/:slug", "routes/api.help.articles.$slug.ts"),
  // Email tab AI tools (draft, rephrase, proofread, translate, search).
  route("api/ai/email", "routes/api.ai.email.ts"),
  route("api/email/contacts", "routes/api.email.contacts.ts"),
  route("api/email/unread", "routes/api.email.unread.ts"),
  route("api/email/threads", "routes/api.email.threads.ts"),
  route("api/email/attachment", "routes/api.email.attachment.ts"),
  // Core/Admin member search — manual applicant-email link in the Email tab.
  route("api/users/search", "routes/api.users.search.ts"),
  route("api/places/search", "routes/api.places.search.ts"),

  // BetterAuth catch-all: all /api/auth/* requests (sign-in, sign-up, session,
  // callback, etc.) are forwarded to the BetterAuth handler. Phase 0 scaffolding
  // — not wired into existing auth flows yet.
  route("api/auth/*", "routes/api.auth.$.ts"),

  // Meeting-note recording: transcript in, notes Markdown out. Same provider
  // gating as api/ai/doc.
  route("api/ai/meeting-notes", "routes/api.ai.meeting-notes.ts"),
  // Enhance (specs/meeting-notes-model.md §2): same permission/budget as
  // Write notes above, merges the model's plan against the note's typed
  // blocks instead of appending a fixed summary.
  route("api/ai/meeting-notes/enhance", "routes/api.ai.meeting-notes.enhance.ts"),
  // Meeting recording: the page (or desktop app) creates a row, PCM chunks
  // land in S3, Stop dispatches the transcription provider, whose callback
  // lands on /result. Desktop app depends on these (see
  // desktop/src-tauri/src/recording.rs).
  route("api/meeting-recordings", "routes/api.meeting-recordings.ts"),
  route("api/meeting-recordings/active", "routes/api.meeting-recordings.active.ts"),
  route("api/meeting-recordings/:id", "routes/api.meeting-recordings.$id.ts"),
  route("api/meeting-recordings/:id/chunks", "routes/api.meeting-recordings.$id.chunks.ts"),
  route("api/meeting-recordings/:id/result", "routes/api.meeting-recordings.$id.result.ts"),

  // A learner's own journey lab, on its own page.
  route("lab-site/:siteId/*", "journeys/routes/lab-site.$siteId.ts"),

  ...LEGACY_REDIRECTS.map((r) => route(r.path, "routes/legacy-redirect.ts", { id: `legacy:${r.path}` })),
] satisfies RouteConfig;
