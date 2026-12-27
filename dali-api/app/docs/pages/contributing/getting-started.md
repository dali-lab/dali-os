---
title: "Getting started"
description: "Clone the repo, start a local database, and run DALI OS on your machine."
questions: ["How do I run DALI OS locally?","How do I start the local database?","Do I need Redis locally?"]
---

## What you need

- Node 22. Newer Node versions format dates and numbers differently from CI and Fly, and Node 25 breaks jsdom's `localStorage` (run tests with `NODE_OPTIONS=--no-experimental-webstorage` if you are on it).
- Docker, for the local Postgres.
- npm. The repo uses npm only.

## Clone and install

```bash
git clone git@github.com:dali-lab/dali-os.git
cd dali-os/dali-api
npm install
cp .env.example .env
```

Fill in `dali-api/.env` from `.env.example`. A local run needs the database URL and little else. Integration credentials such as Slack, Gmail and Zoom are only needed for the feature you are touching.

## Start the database

From the repo root:

```bash
docker compose up db
```

This starts Postgres 16 with pgvector (`pgvector/pgvector:pg16`) at `dali:dali@localhost:5432/dali`, the URL the seed script uses. If you have an older `postgres:16-alpine` volume, run `docker compose down -v` first and reseed.

`docker compose up` with no service name also runs the API in a container, with the app on port 3001, collab on 3002 and Prisma Studio on 5555.

## Generate the Prisma client

```bash
npx prisma generate
```

Run this first in every fresh checkout or worktree. Tests, typecheck and the dev server all import `app/generated/`.

## Seed and run

```bash
npm run db:reset:local   # destroys and reseeds the local database
npm run dev
```

The app is at `http://localhost:3001` and the collab server at port 3002.

> **Note:** `db:reset:local` wipes the database it points at. Use it only against a local database.

## Sign in locally

Open `/dev-login` to skip the real sign-in. `/dev-login-as` signs in as a specific seeded person. Both routes exist only in non-production builds.

## No Redis locally

Redis is optional. Without `REDIS_URL`, realtime collab and server-sent event streams run in a single process, which is the normal local setup. Set `REDIS_URL` only to test fan-out across machines, since that behavior only shows up in production.

## Commands

Run these from `dali-api/`.

| Task | Command |
| --- | --- |
| Unit tests | `npm test` |
| Coverage | `npm run test:coverage` |
| Integration tests | `DATABASE_URL=<throwaway local db> npm run test:integration` |
| End-to-end tests | `npm run test:e2e` |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Build | `npm run build` |
| Dev server | `npm run dev` |
| Regenerate the API reference | `npm run docs:reference` |

Lint runs the React hooks rules and the rules that flag native form controls where a shared component exists. There is no Prettier.

## Next

- [Architecture](/contributing/architecture) explains how the pieces fit.
- [Testing](/contributing/testing) lists what a change has to ship with.
