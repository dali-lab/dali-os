import type { Route } from "./+types/api.timetable.courses";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isLabMember } from "~/lib/roles";
import { COURSE_HIT_SELECT, toCourseHit } from "~/lib/timetable-search.server";

const LIMIT = 20;

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isLabMember(auth.user.sub))) return Response.json({ error: "Forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const termId = url.searchParams.get("termId")?.trim() ?? "";
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  if (!termId || q.length < 2) return Response.json({ courses: [] });

  const courses = await prisma.courseOffering.findMany({
    where: { termId, searchText: { contains: q } },
    orderBy: [{ subject: "asc" }, { number: "asc" }, { section: "asc" }],
    take: LIMIT,
    select: COURSE_HIT_SELECT,
  });

  return Response.json({ courses: courses.map(toCourseHit) });
}
