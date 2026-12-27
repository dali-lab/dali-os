import { prisma } from "~/lib/db.server";

export async function action({ request }: { request: Request }) {
  if (request.headers.get("x-jobs-secret") !== process.env.JOBS_TICK_SECRET) {
    return new Response(null, { status: 403 });
  }
  return { jobs: await prisma.scheduledJob.count() };
}
