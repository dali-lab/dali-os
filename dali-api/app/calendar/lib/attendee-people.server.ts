import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { generalCalendarName, isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";

export const emailKey = (raw: string): string => raw.trim().toLowerCase();

export type AttendeePerson = { name: string; photoUrl: string | null };
export type AttendeePeople = Map<string, AttendeePerson>;

type EventPeopleSource = {
  organizerEmail?: string;
  attendees?: { email?: string }[];
};

export function eventPeopleEmails(events: EventPeopleSource[]): string[] {
  const emails = new Set<string>();
  for (const e of events) {
    if (e.organizerEmail) emails.add(emailKey(e.organizerEmail));
    for (const a of e.attendees ?? []) if (a.email) emails.add(emailKey(a.email));
  }
  return [...emails];
}

const USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  daliEmail: true,
  dartmouthEmail: true,
  personalEmail: true,
  email: true,
} as const;

/** Members behind a set of addresses, keyed by lowercase address. One user query and one alias query for the whole window. */
export async function loadAttendeePeople(emails: string[]): Promise<AttendeePeople> {
  const people: AttendeePeople = new Map();
  if (emails.length === 0) return people;
  const [users, aliases] = await Promise.all([
    prisma.user.findMany({
      where: {
        OR: [
          { daliEmail: { in: emails } },
          { dartmouthEmail: { in: emails } },
          { personalEmail: { in: emails } },
          { email: { in: emails } },
        ],
      },
      select: USER_SELECT,
    }),
    prisma.userEmail.findMany({
      where: { address: { in: emails } },
      select: { address: true, user: { select: USER_SELECT } },
    }),
  ]);

  const wanted = new Set(emails);
  const photos = new Map<string, Promise<string | null>>();
  const photoFor = (id: string, stored: string | null) => {
    let p = photos.get(id);
    if (!p) photos.set(id, (p = resolvePhotoUrl(stored)));
    return p;
  };
  const claim = async (address: string | null | undefined, u: (typeof users)[number]) => {
    const key = address ? emailKey(address) : null;
    if (!key || !wanted.has(key) || people.has(key)) return;
    const name = fullName(u);
    if (!name) return;
    people.set(key, { name, photoUrl: await photoFor(u.id, u.photoUrl) });
  };
  for (const u of users) {
    for (const addr of [u.daliEmail, u.dartmouthEmail, u.personalEmail, u.email]) await claim(addr, u);
  }
  for (const row of aliases) await claim(row.address, row.user);
  return people;
}

export function organizerDisplayName(
  e: { organizerName?: string; organizerEmail?: string; calendarId: string },
  people: AttendeePeople,
): string | undefined {
  const member = e.organizerEmail ? people.get(emailKey(e.organizerEmail)) : undefined;
  if (member) return member.name;
  if (isGeneralCalendarEvent(e.calendarId) && e.organizerEmail === e.calendarId) return generalCalendarName();
  return e.organizerName;
}
