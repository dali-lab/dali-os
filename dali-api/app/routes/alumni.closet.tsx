import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/alumni.closet";
import { loadWardrobe } from "~/alumni/lib/avatar-wardrobe.server";
import { withNext } from "~/alumni/lib/alumni-onboarding";
import { WardrobePage } from "~/components/alumni-game/WardrobePage";

export const meta: Route.MetaFunction = () => [{ title: "My closet · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const data = await loadWardrobe(request);
  if (data instanceof Response) return data;
  if (!data.avatar) return redirect(withNext("/alumni/welcome", data.next));
  return data;
}

export default function AlumniCloset() {
  return <WardrobePage data={useLoaderData<typeof loader>()} view="closet" />;
}
