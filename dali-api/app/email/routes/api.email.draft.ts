import type { ActionFunctionArgs } from "react-router";
import { submitEmailAction } from "~/email/lib/email.server";

// A plain fetch to /email gets the page's HTML back; a route with no component answers with JSON.
export function action({ request }: ActionFunctionArgs) {
  return submitEmailAction(request);
}
