# DALI OS PM journey handoff

## Resume here
Ellie wants the next iteration of the private journey review and a narrated, captioned before-and-proposed video. She asked to checkpoint before the usage limit. The last completed iteration is in [pm-journey](pm-journey/). The latest comments below take precedence over those screenshots. The next video has not been recorded. This checkpoint contains design work, no product changes.

- [Review and proposed screens](https://chatgpt.com/space/page_2e1d472d290c81919ca48c1fcf3c17aa)
- [Two existing videos](https://chatgpt.com/space/page_456719e9e47481918374b907d232f86c)
- [Planning walkthrough](https://chatgpt.com/space/page_0fc3c8e499388191abc3632febdc3a2f) and [meeting walkthrough](https://chatgpt.com/space/page_cd9a5a8a9ce881918eb8c079aacb31eb)
- [Five alternatives per problem and votes](https://chatgpt.com/space/page_255c94cb0cb081919f8c3e278ec0ae6a)

These are private review links. The 247 observations include overlap across five AI reviewers. Votes use two points for first and one for second. Screens P00–P37 and M01–M10 are walkthrough IDs, including suffixes. P04 is unused. P30 starts a separate run as a team member. The review used desktop staging 21b5282 with seeded data. Only P00 shows the local default planning flag off. Calendar data and sending were simulated. Never send a real invite to test this.

## Approved behavior
1. Prevent invalid assignments before save. In P26–29 an off-team editor was silently preselected, picked Ada, then hit an error. Start unassigned unless the editor belongs to the team. Show all selected people, allow removal and validate stale selections before submit. Preserve drafts and keep server validation. Test off-team editors, roster changes, unassigned tasks and valid self-assignment.
2. Separate story ownership from task assignment. In P35 the story is unowned, but Outline at P36 shows Marcus in Owner because he has a task. Ada owns the Account access epic, meaning she is responsible for its overall outcome. Nobody owns Sign in with email. Marcus is assigned Design the sign-in screen only. Never infer a story owner. Offer explicit assignment.

## Latest feedback to prototype next
- Remove the extra Responsibility and Person columns invented for the previous mock. Try one Owner column for epic and story rows and an inline “Assigned to Marcus” on the task. Keep Unowned explicit. Show a second option if useful.
- Compare an editable title with a Story breadcrumb against a short “Story” label. Drop the redundant Story name caption. Make Done when a prominent section. Use normal checkbox rows with one always-empty line. Enter appends an item, leaves another blank and keeps focus. Never persist a blank item. No separate Add criterion button.
- Add tasks inline under the story. Keep the parent visible. Show title, eligible project teammates, sprint and due date as compact controls. Suggest contributors first without hiding the rest of the roster. A story’s sprint span comes from tasks. Suggest the single relevant sprint when possible, show the choice for multiple or no scheduled sprints, and never silently change sibling dates. Prioritize dates within the sprint, preserve custom dates and the default deadline behavior. Backlog has no due date.
- Preserve the approved meeting layout, 32px portraits for You and Theo, no ranked times, clear hour lines and a white live range label. Replace the continuous gradient with discrete 0/2, 1/2, 2/2 swatches. Shrink the count. Show availability once. Mock both fully free and partial availability for 8:45–10:00 AM Eastern, e.g. Theo busy 9:15–9:30. Report the actual overlap, distinguish unknown data, and allow keyboard or typed edits. Sample portraits in time.png are from Random User.
- Next priorities to show include consistent sprint dates, inherited vs scheduled ranges and a filtered readiness check. Follow STYLE_GUIDE.md and existing UI primitives. Use Mulish, compact controls and the Lab accent. Show proposals for approval before publishing changes.

## Engineering and media notes
Fetch current staging first and recheck behavior. This branch is a snapshot. Do not merge the separate [earlier draft PR](https://github.com/dali-lab/dali-os/pull/3376) or push this checkpoint onto its branch. Its head was 19e6841 and it had a broad diff and conflicts at last check. Check current status before integrating. Use a fresh branch off staging for implementation. Verify the epic-story-management flag locally only.

Under dali-api/app check projects/progress/new-task/NewTaskDialog.tsx, projects/lib/project-team.server.ts, projects/progress/list/PlanList.tsx and plan-model.ts, projects/progress/panels/StoryPanel.tsx, calendar/components/CreateEventModal.tsx, components/ui/Avatar.tsx and help/articles/project-progress.md. Test desktop, keyboard and mobile with local fixtures.

If the workspace persists, /workspace/work/journey contains shots/, revised.cjs (Playwright mockups), revised/ (prior MP4s), v1.py and v2.py (video layouts), and the two narration timing files narr.json and revnarr.json. Work in a fresh subfolder to preserve prior exports. Only use Sound for new narration. Verify audio, captions and final links. Use Pages for private delivery because the user had trouble opening service previews. Never commit local databases, credentials or audio continuation files.
