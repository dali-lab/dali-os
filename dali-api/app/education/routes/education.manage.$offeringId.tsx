import type { Route } from "./+types/education.manage.$offeringId";
import { redirectToCourse } from "~/education/lib/course-page.server";
import { MEMBER_SURFACE } from "~/education/lib/offering-surface";

export const loader = (args: Route.LoaderArgs) => redirectToCourse(args, MEMBER_SURFACE);
