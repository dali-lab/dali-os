# Applicant repo history and review form fixes

Status: draft plan, 2026-12-20. No Modal, no running applicant code.

Two parts that ship independently:

1. **How the code got written.** One line under each GitHub answer showing
   whether the history was built up over time or dropped in a few commits,
   plus an optional deployed-link question.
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

Every reviewer redoes the git-history and authorship digging separately.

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

## Part 1: How the code got written

### Purpose

Reviewers want to know whether an applicant built the project over time or
whether the code showed up all at once (pasted from elsewhere, generated in
one go, or someone else's work). In Fall 2026, 11 reviews called out git
history ("all commits within 15 to 30 minutes", "1 to 3 commits") and 7 called
out authorship. Each reviewer clicks through GitHub separately. The
"Use of version control" criterion has one of the widest reviewer gaps (1.31
points), so they also reach different conclusions.

What matters is the shape of the history, not when it happened relative to
the deadline. Last-minute work is fine. Two big commits a few minutes apart
and nothing else is the pattern worth seeing.

So this part shows one fact line per GitHub answer, for every reviewer and
interviewer alike. It is a prompt for a question in the interview ("Walk us
through how you built this"), never a verdict. Developing locally and pushing
once, squashing history, or copying from a private course repo all produce the
same pattern for honest reasons.

Not in scope: pinning the commit at the deadline, counting commits after the
deadline, timing relative to the deadline. No reviewer raised any of these.

### What it shows

Under each `github_url` answer in `ApplicationViewer` (reviewer, domain lead,
applications database and interviewer screens):

> 2 commits, 14 minutes apart · the first adds 96% of the code (3,180 lines)

> 41 commits over 12 days · largest adds 19% of the code

> 9 commits by 3 authors · Applicant's account 2, other authors 7

Other states: "Fork of owner/repo", "Private", "Empty", "Couldn't check:
{reason}". Each line links to the repo's commit list.

"Code" counts lines added, leaving out lockfiles (`package-lock.json`,
`yarn.lock`, `uv.lock`, …), `node_modules/`, build output (`dist/`, `build/`,
`.next/`), minified files, images and other binaries. Notebook output cells
inflate counts, so `.ipynb` counts as code but is flagged in the line when it
makes up most of the additions.

**Blind review:** author names reveal identity. In blinded views, authors show
as "Applicant's account" (when the commit author login matches the URL owner)
and "Other author 1, 2…". The repo URL already contains the applicant's
username, so blinding of GitHub answers is leaky today. Flag that to hiring
leads; fixing it is out of scope.

### How it's computed

`app/hiring/lib/repo-history.server.ts`, pure summarizer plus a fetcher.

1. Through `githubAppClient()` (installation token, 5,000 requests per hour):
   repo metadata (fork, parent, default branch), then the commit list on the
   default branch, up to 200 commits.
2. Commit detail (files with additions) for each commit, up to 60 calls. Past
   60 commits the history is clearly spread out; record "60+ commits" and use
   the per-week totals from the code frequency stats instead.
3. Summarize: commit count, span from first to last commit, authors with
   commit counts, share of added code lines in the largest commit.

About 70 repos a cycle, most with few commits, so a few thousand calls in
total. That's well within the limit.

### When it runs

Once per repo, when review starts: a job `applicant-repo-history` (one
registry entry, setting `maxPerRun`, default 20) picks submitted domain
applications whose domain deadline has passed and that have a `github_url`
answer with no summary yet. The job follows the jobs rules: idempotent per
row; per-row failures go through `jobFailures()` and are recorded on the row;
it throws when the GitHub App env is missing in prod. A domain lead can
re-run one from the application ("Refresh") if the applicant fixed a private
repo.

Running it on page view instead would put GitHub latency and rate limits on
the review screen. Running it once keeps every reviewer looking at the same
numbers.

### Data

One additive table:

```prisma
model ApplicationRepoHistory {
  id                  String            @id @default(cuid())
  domainApplicationId String
  domainApplication   DomainApplication @relation(fields: [domainApplicationId], references: [id], onDelete: Cascade)
  questionKey         String
  url                 String
  status              RepoHistoryStatus // Ok | Private | Empty | Error
  summary             Json?             // zod-validated, shape below
  error               String?
  checkedAt           DateTime
  @@unique([domainApplicationId, questionKey])
}
```

```ts
summary: {
  fork: boolean, parent?: string,
  commitCount: number, commitsCapped: boolean,
  firstCommitAt: string, lastCommitAt: string,
  authors: { login?: string; name: string; commits: number }[],
  addedLines: number, largestCommitShare: number, // 0..1
  notebookShare: number,                          // 0..1
}
```

### Deployed link (separate, optional)

New question type `website_url`. Add it to the `Question['type']` union, the
form builder, the URL checks in `use-apply-url-checks.ts` (submit-time
reachability, like the others), `AnswerDisplay`'s `URL_TYPES` and
`NON_ANNOTATABLE_TYPES`. Domain leads add "Deployed link (optional)" to dev
challenge forms. It renders as a link. No screenshots or uptime checks in this
version; add them only if reviewers ask.

### MCP and docs

- `get_application` adds `repoHistory` per domain application (additive). Run
  `npm run docs:reference`, add a Changed line in `app/docs/pages/changelog.md`.
- Update the reviewer help article in `app/help/articles/`.
- Feature flag `hiring-repo-history`.

### Tests

- Summarizer (pure): largest-commit share, lockfile and build-output
  exclusion, binary exclusion, notebook share, author grouping, applicant
  login match, the 60-commit cap and the weekly fallback, single-commit repo,
  fork parent.
- Fetcher with the GitHub client mocked (`__setGitHubClientForTests`): private,
  empty, rate-limited (recorded as Error, retried next tick).
- Job: one row per answer, rerun is a no-op, refresh replaces the row, throws
  without GitHub env in prod.
- Fact line DOM tests for each state, blinded and not.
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
| 3 | Part 1 behind `hiring-repo-history`, `website_url` | review starts |
| 4 | R4, R5 | review week |

Phases 1 to 3 are independent PRs. Part 1's migration only adds a table.

## Open questions

1. Add "Strong No Hire" (R3), or keep 5 levels?
2. Should the fact line show in interviewer prep too, or only to reviewers?
   (Plan: everywhere `ApplicationViewer` renders.)
