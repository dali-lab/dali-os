# Applicant repo facts and review form fixes

Status: draft plan, 2026-12-20. No Modal, no running applicant code.

Two parts that ship independently:

1. **Link facts.** Record facts about the links applicants submit (GitHub repos,
   and a new optional deployed-site link) when the domain deadline passes, and
   show them under the answer in the review screen.
2. **Review form and rubric.** Fix the scoring UI and rubric tooling problems
   that Fall 2026 data shows.

## Evidence (Fall 2026 Hiring, read through MCP, aggregates only)

54 submitted domain applications, 96 reviews (86 submitted), 37 reviewer pairs
on the same rubric.

**What reviewers already check by hand, from feedback text (79 reviews with feedback):**

| Theme | Reviews | Examples (paraphrased) |
|---|---|---|
| AI-generated / vibe-coded | 33 | "repo looks mostly Claude-coded" |
| README or docs | 12 | README describes files that don't exist |
| Git history | 11 | all commits within 15 to 30 minutes, 1 to 3 commits total |
| Ran it or used the deploy | 8 | live search returned hardcoded pairs; frontend URL was a placeholder |
| Authorship | 7 | outside sample mostly a teammate's work; partner credit removed |

Every reviewer redoes the git-history and authorship digging separately. Nothing
records which commit they looked at, so a repo edited after the deadline is
invisible.

**Scoring:**

- Unscored criteria: 27% of cells missing on Engineering reviews, 14% on Data.
  3 reviews were submitted with no scores, 3 with no recommendation.
- 9 scores of 0 on a 1 to 5 scale. Most read as "not scored" or "can't tell": the slider
  starts at 0, so 0 and "untouched" look the same.
- Reviewers disagree a lot: mean gap of 1.18 points per criterion. The general
  criteria every domain shares disagree most (Authenticity 1.45,
  Collaboration 1.41, Commitment 1.38, Motivation 1.34).
- 7 of 37 pairs (19%) are 2+ steps apart on the recommendation (3 pairs are 3
  steps apart). In 8 of 37 pairs the reviewer with the higher score total gave
  the lower recommendation.
- Score totals are never aggregated anywhere in the app; delibs and summaries
  use the recommendation only. Reviewers fill in 14 to 29 sliders that no screen adds up.

**Rubrics:**

| Rubric | General + domain criteria | Domain criteria without description |
|---|---|---|
| Fullstack | 5 + 9 | 9 of 9 |
| Data | 5 + 10 | 10 of 10 |
| Engineering | 5 + 24 | 24 of 24 |
| UI/UX | 5 + 18 | 18 of 18 |
| PM | 5 + 14 | 0 |
| AR/VR | 5 + 9 | 8 of 9 |

- "Clearly not unreasonably AI-generated" (Fullstack, Data, Engineering, AR/VR)
  duplicates the general "Authenticity & Thoughtfulness". PM and Engineering
  have similar overlaps.
- Engineering carries design and software criteria (user research, sketching,
  studio art portfolio, architecture) next to its real ones.
- The recommendation help text mentions "Strong No Hire", which isn't an option.

## Part 1: Link facts

### Scope

For each `github_url` answer on a submitted domain application, and each new
`website_url` answer:

- **GitHub:** the commit at the deadline, a link to the code as it was then,
  commits made after the deadline, commit history facts, fork status.
- **Website:** reachable at the deadline (status, final URL, page title,
  screenshot), and whether it is still up during review.

Facts only. No score, no recommendation, no "AI-generated" label.

### Data

One additive table (no change to existing tables):

```prisma
model ApplicationLinkCheck {
  id                  String            @id @default(cuid())
  domainApplicationId String
  domainApplication   DomainApplication @relation(fields: [domainApplicationId], references: [id], onDelete: Cascade)
  questionKey         String
  kind                LinkCheckKind     // Github | Website
  url                 String
  status              LinkCheckStatus   // Ok | Private | Empty | Unreachable | Error
  deadlineAt          DateTime          // the deadline this check pinned against
  pinnedAt            DateTime?         // when the job captured the deadline state
  pinnedRef           String?           // GitHub: commit SHA at deadline
  pinEstimated        Boolean @default(false) // true when pinned late from commit dates
  latestRef           String?           // GitHub: HEAD at last recheck
  lastCheckedAt       DateTime?
  facts               Json?             // shape per kind, below
  screenshotKey       String?           // Website: S3 key of the deadline screenshot
  error               String?
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  @@unique([domainApplicationId, questionKey])
  @@index([status, lastCheckedAt])
}
```

`facts` for GitHub (validated with zod in code):

```ts
{
  defaultBranch, createdAt, fork: boolean, parent?: "owner/repo",
  commitCount, commitsCapped: boolean,      // stop paging at 500
  firstCommitAt, lastCommitAt, activeDays,
  commitsInLast24h,                         // before the deadline
  authors: [{ login?: string, name: string, commits: number }],
  commitsAfterDeadline: number,
}
```

`facts` for Website: `{ httpStatus, finalUrl, title, upAtDeadline, upAtLastCheck, downSince? }`.

### Deadline

Deadline = `submittedAt` for an accepted late submission. Otherwise the domain's
`closeDate`, falling back to the cycle's `closeDate` (the same rule the apply
form uses; reuse that helper and don't copy it).

### Job: `applicant-link-checks`

One entry in `app/jobs/registry.ts`. Settings: `maxPerRun` (default 40),
`recheckHours` (default 24).

Each tick:

1. **Pin:** submitted domain applications whose deadline has passed and that
   have `github_url` / `website_url` answers without a pinned check. Upsert a
   row per answer.
   - GitHub: read HEAD through the git smart-HTTP refs call `checkGitHubUrl`
     already makes (no token needed); extend it to return the SHA. Then read
     repo metadata and the commit list at that SHA through `githubAppClient()`
     (installation token, 5,000 requests per hour; about 70 repos × ~8 calls per cycle).
   - If the job first sees an application more than 1 hour after its deadline
     (job off, backfill of a past cycle), pin from the commit list with
     `until=deadline` and set `pinEstimated`. Commit dates are set by the
     author, so the UI says "estimated".
   - Website: fetch through `net-guard.server.ts` / safe-fetch (blocks private
     addresses), then a screenshot with the Chromium already in the image
     (`renderHtmlToPng` sibling that navigates to a URL in a fresh context with
     no cookies, the existing hard timeout, JS on). Upload to S3.
2. **Recheck:** rows of cycles still in `UnderReview`, not checked in
   `recheckHours`. GitHub: compare HEAD with `pinnedRef`, update
   `commitsAfterDeadline`. Website: refetch, update `upAtLastCheck` / `downSince`.

The job follows the jobs rules: idempotent per row; per-row failures go
through `jobFailures()` and set `status: Error`; it throws when the GitHub App
env is missing in prod.

### New question type `website_url` (additive)

- Add to the `Question['type']` union, the form builder, the
  `isUrlType` / `UrlQuestionType` list in `use-apply-url-checks.ts` (it then
  gets a submit-time reachability check like the others), `AnswerDisplay`'s
  `URL_TYPES`, and `NON_ANNOTATABLE_TYPES`.
- Domain leads add "Deployed link (optional)" to dev challenge forms. No
  challenge-specific code anywhere, so changing challenges each cycle doesn't
  matter.

### UI

A small facts block directly under each checked answer in `ApplicationViewer`.
That covers the reviewer, domain lead, applications database and interviewer
screens at once.

GitHub, normal case:

> **At deadline:** `abc1234` · View code at deadline
> 42 commits over 9 days by 1 author · 6 in the last 24 hours
> **3 commits after the deadline** · Compare

Other states, all in plain copy:

- Fork of `owner/repo`.
- Several authors, with commit counts.
- "Estimated from commit dates".
- "Private at the deadline".
- "Empty at the deadline".
- "Couldn't check: {reason}".
- "Not checked yet": before the deadline, or the job is off.

Website: screenshot thumbnail (opens full size), "Up at the deadline" /
"Down since Nov 3", link.

**Blind review:** author names and logins reveal identity. In blinded views, show
authors as "Applicant's account" (login matches the answer URL's owner) and
"Other author 1, 2…". The repo URL already contains the owner's username, so
blinding of GitHub answers is leaky today. Flag that to hiring leads; fixing
it is out of scope.

### MCP and docs

- `get_application` adds `linkChecks` per domain application (additive). Run
  `npm run docs:reference`, add a Changed line in `app/docs/pages/changelog.md`.
- Update the reviewer help article in `app/help/articles/` to describe the
  facts block.
- Feature flag `hiring-link-checks` (role targeting: Core and domain leads
  first).

### Tests

- Deadline resolution: domain close, cycle fallback, late submission.
- `checkGitHubUrl` returns HEAD SHA; empty and private repos unchanged.
- Facts builder (pure): author grouping, last-24h count, active days, the
  500-commit cap, fork parent.
- Job: pins once (idempotent rerun), estimated pin when late, recheck updates
  only `latest*`, per-row error recorded, throws without GitHub env in prod.
  GitHub client mocked via `__setGitHubClientForTests`.
- Website check: private IP rejected, timeout recorded as Unreachable,
  `downSince` set once and cleared on recovery.
- Facts block DOM tests for each state and the blinded author labels.
- Integration test: unique `(domainApplicationId, questionKey)` upsert under
  two concurrent ticks.
- `website_url`: form builder renders it, apply check runs, answer renders as a
  link.

## Part 2: Review form and rubric

Ordered by value per effort.

### R1. "Not scored" instead of 0 (small)

Replace the native range slider in `reviewer.application.$id.tsx` with
`Segmented` options 1 to `maxScore`. `Segmented` already supports a value
of `""` for nothing picked. An untouched criterion stays absent from
`scores`. Add a "Can't tell" option that stores nothing and records the key
in a new `unscorable: string[]` on the review JSON. It covers blank challenges
(two Engineering reviews this cycle). Existing 0s are left alone and render
as 0.

### R2. Submit checks (small)

`submitReview` (server) rejects a missing recommendation. Unscored criteria
are a soft check: the Submit button lists them through `useConfirmSubmit()`
("3 criteria have no score. Submit anyway?"). Server test plus DOM test.

### R3. Fix the recommendation help text (tiny)

The InfoTip mentions "Strong No Hire", which doesn't exist. Change the copy.
Whether to add a fifth level on the no side (the scale has 3 hire-side
levels and 2 no-side) is a team decision. Stored strings feed
`RECOMMENDATION_TONES` and delibs, so adding one needs care.

### R4. Score anchors on criteria (medium)

Criteria are JSON on `RubricVersion`, so this needs no migration. Add an
optional `anchors: { low?: string; mid?: string; high?: string }` to
`RubricCriterion` (types, rubric editor in `RubricDetail.tsx`). Show them
under the criterion in the review form and in the segmented option tooltips.
Start with the 5 shared general criteria. They disagree most, and one rubric
fixes every domain.

The rubric editor warns on a criterion with no description and on more than
10 criteria in a section. Domain leads' "challenge ready" confirmation shows
the same warnings.

### R5. Make score totals visible (medium)

- In the review form, show "Average 3.4 across 12 scored" above the
  recommendation, so a reviewer sees their own mismatch before submitting.
- In domain lead and delib views, show reviewers side by side per application
  with the average and recommendation. Mark pairs 2+ recommendation steps
  apart as "Reviewers disagree" so leads talk about them first.

### R6. Rubric content cleanup (no code, domain leads)

Hand this to the domain leads before the next challenge cycle:
- Drop "Clearly not unreasonably AI-generated" from domain rubrics. The
  general "Authenticity & Thoughtfulness" covers it.
- Rebuild Engineering to its own criteria (requirements, testing plan, Fusion
  practice, build, design for assembly, ENGS 21 process, presentation):
  about 7, down from 24.
- Trim UI/UX's 18 and PM's 14 toward 6 to 8.
- Give every remaining criterion a description and anchors.
- Fullstack "Use of version control" can now refer to the facts block
  ("see commit history under the repo").

### R7. MCP cleanup (small)

`get_application`'s `criteriaByKey` returns every historical criterion of the
rubric, including 4 legacy general criteria nobody scores. Return the current
and pinned versions' criteria, and fall back to history only for keys a
review actually has.

## Rollout

| Phase | Ships | Before |
|---|---|---|
| 1 | R1, R2, R3, R7 | next cycle that has challenges |
| 2 | R6 content pass with domain leads | challenge forms open |
| 3 | Part 1 behind `hiring-link-checks`, `website_url` | challenge deadline |
| 4 | R4, R5 | review week |

Phases 1 to 3 are independent PRs. Part 1's migration only adds a table.

## Open questions

1. Add "Strong No Hire" (R3), or keep 5 levels?
2. Should a late-accepted submission pin at its `submittedAt` or at the
   original deadline? (Plan: `submittedAt`.)
3. Screenshots of applicant sites: store for the cycle only, then delete with
   other applicant files at the retention cutoff?
4. Tell applicants in challenge instructions that DALI records the repo state at
   the deadline? (Recommended: yes, one line.)
