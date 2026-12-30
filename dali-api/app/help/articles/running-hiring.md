---
title: Running a hiring cycle
summary: How Core sets up and runs a cycle, from opening applications through decisions, waitlists and onboarding new members.
audience: [core, admin]
paths: [/hiring/lead, /hiring/lead/cycle/:id, /hiring/lead/internal-cycle/:id, /hiring/waitlists, /hiring/onboarding, /hiring/library, /hiring/settings, /hiring/rubrics/:id, /hiring/confidentiality-agreements/:id, /hiring/cycles/:cycleId/confidentiality]
keywords: [cycle, application window, waitlist, onboarding, rubric, agreement, confidentiality, release decisions, hiring settings, profile form, drive folders, library, complete cycle]
questions: ["How do I create a hiring cycle?","How do I release decisions to applicants?","How do I run a waitlist?"]
---

Core runs hiring from the **Hiring** area. The **Cycles**, **Waitlists** and **Onboarding** tabs are Core-only. **Library** is for Core and admins, and **Hiring settings** is Core-only. Domain leads and reviewers use other tabs; see [Leading a domain in hiring](/help/articles/domain-leads) and [Reviewing and interviewing applicants](/help/articles/hiring).

## Create a cycle

1. Open [Cycles](/hiring/lead) and click **New cycle**.
2. Enter a **Name**, pick a **Term** and choose the **Applicants** group (for example Students, Interns or Lab members).
3. The new cycle opens in Draft. The term sets the dates: the default application window opens at the start of week 4 and closes at the end of week 5, and you can edit both dates.

Only an admin can create a Lab members cycle. Core creates the others.

## Set up in Draft

The cycle page has a tab per phase: Setup, Review, any Interviews and delib rounds, and Decisions. A cycle with a custom shape can add rounds in **Timeline**. Phase tabs show a check when their tasks are done. In **Setup**:

- **Term and dates**: the term, open and close dates, and when offers and waitlist responses are due.
- **Audience**, **Domains** and **General application**: the domains in the cycle (domain leads set up their own details on their Domain tab), and the application form. Cycles that use challenges require them per domain.
- **Continued interest** (Students): a form returning waitlisters fill out to reuse their application.
- **Application events**: hiring events applicants can attend, with check-in.
- **Blind review**: switch it **On** or **Off**. When on, everyone sees "Applicant N" until a domain sends interviews or closes its first delib.
- **Confidentiality agreement**: bind an agreement so reviewers must sign before seeing applicants. Once anyone has signed, you can switch to another version but can't remove the agreement.
- **Decision emails** and **Notification emails**: the email each decision or notice sends. A decision can't be released until its email is written.

When the close date is set, every domain is ready and the application form is added, click **Open applications** at the top. To stop taking submissions, click **Close applications**, which moves the cycle to under review. Extend the close date later with **Deadline extension** on the Setup tab.

### What applicants see

The application is one long page: domains, start term, general questions, the questions for each domain they picked, then a check that lists every missing answer with a link to it. A page break in the general form or a domain form starts a new page, and applicants can move between pages freely. Answers save as they type.

Applicants can submit one finished domain and leave another for later. A domain they haven't submitted reads **Not submitted**, and they can finish it until that domain closes. A domain they already submitted has to stay complete, or nothing else can be submitted. After they submit, their application page has a **Status** tab, with the steps for each domain, and an **Answers** tab. To withdraw from one domain, they use the page's **More actions** menu. An applicant who withdraws can reopen their application while applications are open. It stays out of review until they submit it again. When they do, a domain that closed after they sent it goes back into review as it was. A domain that closed before they sent it isn't reviewed.

## Staff the cycle

On the **Review** tab, add people under **Reviewers** (or **Reviewer pool** for member cycles) and **Interviewers**. **Review progress** shows submissions per domain.

Click **Assign reviewers** in **Review progress** to give applications their reviewers in every domain at once. It needs the general rubric and at least one reviewer. On Students cycles each application gets two of its domain's reviewers, and cycles with challenges also need each domain's rubric. On Interns and Lab members cycles everyone in the pool gets every application. Run it again after you add reviewers or more applications come in: existing assignments stay as they are.

An interview round has its own tab with an **Interview schedule**: slot length, buffer, day hours, start and end dates, booking, reschedule and cancel notice, and rooms. Turn on **Hold these rooms for interviews** to block other bookings during interview hours. **Schedule** lists every interview and pending invite. From it you can resend an invite, let an applicant rebook, change the location, reassign an interviewer or cancel.

Domain leads run deliberations from their own pages. The delib tab shows each domain's progress.

## Release decisions

1. After a domain closes a delib, its draft decisions become interview invites (on the Interviews step) or final drafts.
2. Interview invites appear under **Interview invites**. Drafts need to be finalized by the domain lead (or by you with **Finalize all** on member cycles).
3. Finalized decisions appear under **Decisions to release**. Release one at a time, or use **Release all** (or **Release shown** when filtered).
   - Each acceptance shows the start term its email will use: the applicant's pick, the one term the cycle offers, or the cycle's own term when it offers none. Change it from the row.
   - When the cycle offers more than one start term and the applicant didn't pick one, the row shows **No start term** and can't be released until you set one.
4. Confirm. This emails applicants straight away and can't be undone. Accepting someone who still has an open application in another domain also closes that one, and the confirmation names it.
   - Only the newest decision counts. If a delib is reopened and closed with a different result, the earlier one leaves the list and can't be released.
   - Once an acceptance or rejection is released for a domain, no other decision for that domain can go out. Accept someone on the waitlist from [Waitlists](/hiring/waitlists).
5. When every decision is out, click **Complete cycle** under **Complete the cycle** and confirm. If interviews or decisions are still outstanding, you're told how many first. A completed cycle can't be reopened.

## Feedback requests

Applicants who weren't accepted can ask for feedback on each role they applied to, once per role. You and the role's domain leads get a notification. Every request for the cycle is listed under **Feedback requests** on the **Decisions** tab. Reply by email, then click **Mark answered**.

## Waitlists

[Waitlists](/hiring/waitlists) groups waitlisted applicants by domain across cycles. Drag to set the order; if two people share a rank, **Keep this order** settles it. For each person:

- **Accept** promotes them to a member, creates their DALI account and sends the acceptance email, even if the cycle is closed.
- During staffing you can also try someone from the waitlist on a project and accept them from the staffing board. See [Running staffing](/help/articles/running-staffing).
- **Remove from waitlist** removes them. On Students cycles they get the continued interest email inviting them to reapply. Use **Remove all from waitlist** for the whole shown list.

## Onboarding

[Onboarding](/hiring/onboarding) lists accepted applicants and their setup progress: **DALI email**, **Slack**, **Figma** (tick the checkbox once invited) and **Profile form**. Filter by start term, cycle and domain, and set a start term from a row. Send a reminder for a step, choosing the channel: **DALI OS**, **Slack DM**, **Email · DALI** or **Email · Dartmouth**.

Choose the profile form itself in [Hiring settings](/hiring/settings).

**New member Slack channel** makes a public Slack channel for the people starting in a term, named like `#new-membs-27w`. Pick the term and select **Create + invite**. It invites every new member who starts or is staffed that term, plus that term's Core and all Admins. Other returning members are left out. Anyone who isn't on Slack yet is skipped, so run it again once they join; people already in the channel aren't affected. This only works in production.

## Library

[Library](/hiring/library) opens the Hiring folders in Drive: rubrics, application templates and hiring forms. Open a rubric to rename it from its name in the breadcrumb, or to edit its criteria (label, max score, description) and save a new version. A cycle uses the version you picked for it, so a new version does not change a cycle that is already using an older one. Agreements live here too; open one to see who has signed.

## Hiring settings

[Hiring settings](/hiring/settings) holds the setup that stays the same from cycle to cycle.

- **Profile form** picks the form new members fill in to finish onboarding. Their answers fill in their profile. Choose a form and select **Use form**, or **Change** to swap it. **Open for responses** turns it on or off. While no form is chosen or it's closed, new members aren't asked to fill one in.
- **Folders** sets where new hiring forms and application templates are saved.
- **Email templates** opens the words in every hiring email.
