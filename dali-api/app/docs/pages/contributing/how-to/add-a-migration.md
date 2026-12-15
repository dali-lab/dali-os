---
title: "Add a migration"
description: "Change the database schema safely."
questions: ["How do I add a database migration?","Which database URL do migrations use?","Where do migrations run?"]
---

Always change the schema through Prisma's migration workflow. Never edit the database directly.

## Steps

1. Edit `prisma/schema.prisma`.
2. From `dali-api/`, run:

```bash
npx prisma migrate dev --name describe_your_change
```

3. Commit the schema and the new migration in the same pull request.

## Rules

- Never hand-edit an applied migration file.
- Never delete an applied migration file.
- Never edit `schema.prisma` without generating a migration. CI checks for drift between the two.
- Name migrations for what they do.
- Flag data-losing migrations in the pull request description: drops, and non-null columns without a default on populated tables.

`migration-check.yml` enforces the first three and runs pgfence safety analysis. If it fails, read its output, which names the offending migration. Fix the schema or the seed and add a new migration. Do not touch an old one.

## Database URLs

`prisma migrate` needs a non-pooled connection, because it takes a Postgres advisory lock that Neon's pooler cannot hold. `prisma.config.ts` derives the direct URL from `DATABASE_URL` by dropping `-pooler` from a Neon host, and `DIRECT_URL` is an optional override. Runtime traffic uses the pooled `DATABASE_URL`. Details are in `dali-api/prisma/MIGRATIONS.md`.

## Where migrations run

| Environment | What happens on deploy |
| --- | --- |
| Local | `npm run db:reset:local` resets and seeds. |
| Staging | The Neon branch is restored from production, then migrations run. |
| Production | Only new migrations are applied, as the Fly release command. |
| Preview | The database is wiped, all migrations run, then it is seeded. |

Because staging is restored from production before every deploy, never run `prisma migrate resolve` against staging, and treat a data failure on staging as a data failure in production.
