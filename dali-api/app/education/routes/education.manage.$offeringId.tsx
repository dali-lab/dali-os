import { redirect } from "react-router";
import type { Route } from "./+types/education.manage.$offeringId";
import { courseSearch, manageCoursePath } from "~/education/lib/studio-model";

export function loader({ request, params }: Route.LoaderArgs) {
  const { searchParams } = new URL(request.url);
  searchParams.delete("as");
  return redirect(manageCoursePath(params.offeringId, courseSearch(`?${searchParams}`)), 301);
}
