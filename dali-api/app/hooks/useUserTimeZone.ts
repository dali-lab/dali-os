import { useRouteLoaderData } from "react-router";
import { APPLICATION_TZ } from "~/lib/timezone";

type ShellTimeZone = { userTimeZone?: string } | undefined;

export function useUserTimeZone(): string {
  const member = useRouteLoaderData("routes/layout") as ShellTimeZone;
  const portal = useRouteLoaderData("routes/applicant-layout") as ShellTimeZone;
  return member?.userTimeZone ?? portal?.userTimeZone ?? APPLICATION_TZ;
}
