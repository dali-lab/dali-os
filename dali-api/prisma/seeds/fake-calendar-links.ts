/**
 * Links a fake Google calendar to multiple users in a LOCAL database so the
 * calendar UI (events, availability, scheduling) has data to draw without a
 * real Google integration. Pairs with FAKE_GCAL=1, which makes the server
 * answer Google calendar reads from app/calendar/lib/fake-gcal.server.ts
 * instead of googleapis.com; each linked user gets a distinct fake account
 * email and a distinct, deterministic set of events.
 *
 * Idempotent — links are upserted on (userId, provider, externalEmail).
 * Refuses to run against a non-local database.
 *
 *   npm run db:seed:fake-calendars
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../app/generated/prisma/client.js";

const MAX_USERS = 15;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "db"].includes(host)) {
  console.error(`Refusing to seed fake calendar links into non-local database host "${host}"`);
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

interface SeedUser {
  id: string;
  daliEmail: string | null;
  firstName: string;
  lastName: string | null;
}

function fakeEmailFor(user: SeedUser): string {
  const base = (user.daliEmail?.split("@")[0] || `${user.firstName} ${user.lastName ?? ""}`.trim())
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
  return `${base || "member"}.fake@example.com`;
}

async function main() {
  const recent = await prisma.session.findMany({
    orderBy: { lastUsedAt: "desc" },
    select: { userId: true },
    take: 200,
  });
  const ordered: string[] = [];
  for (const s of recent) if (!ordered.includes(s.userId)) ordered.push(s.userId);

  const select = { id: true, daliEmail: true, firstName: true, lastName: true } as const;
  let users: SeedUser[] = await prisma.user.findMany({
    where: { id: { in: ordered.slice(0, MAX_USERS) }, daliEmail: { not: null } },
    select,
  });
  if (users.length < MAX_USERS) {
    const more = await prisma.user.findMany({
      where: { id: { notIn: users.map((u) => u.id) }, daliEmail: { not: null } },
      orderBy: { createdAt: "desc" },
      take: MAX_USERS - users.length,
      select,
    });
    users = [...users, ...more];
  }
  if (users.length === 0) {
    console.error("No users in this database; run the main seed first.");
    process.exit(1);
  }

  const taken = new Set<string>();
  for (const user of users) {
    let externalEmail = fakeEmailFor(user);
    for (let i = 2; taken.has(externalEmail); i++) {
      externalEmail = fakeEmailFor(user).replace("@", `${i}@`);
    }
    taken.add(externalEmail);
    await prisma.userCalendarLink.upsert({
      where: {
        userId_provider_externalEmail: { userId: user.id, provider: "Google", externalEmail },
      },
      update: { enabled: true, syncError: null, subCalendarIds: [externalEmail] },
      create: {
        userId: user.id,
        provider: "Google",
        externalEmail,
        displayName: "Fake Google calendar",
        oauthTokens: "fake-gcal",
        primary: true,
        enabled: true,
        subCalendarIds: [externalEmail],
      },
    });
    console.log(`${user.daliEmail}  ->  ${externalEmail}`);
  }
  console.log(`\nLinked fake calendars for ${users.length} user(s).`);
  console.log("Set FAKE_GCAL=1 in dali-api/.env and restart the dev server to serve fake events.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
