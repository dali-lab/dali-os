import type { Route } from "./+types/portal.education.$offeringId.hub";
import { redirectToCourse } from "~/education/lib/course-page.server";
import { PORTAL_SURFACE } from "~/education/lib/offering-surface";

export const loader = (args: Route.LoaderArgs) => redirectToCourse(args, PORTAL_SURFACE);
