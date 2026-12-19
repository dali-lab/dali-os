import { useLoaderData } from "react-router";
import type { Route } from "./+types/alumni.welcome";
import { loadWardrobe } from "~/alumni/lib/avatar-wardrobe.server";
import { WardrobePage } from "~/components/alumni-game/WardrobePage";

export const meta: Route.MetaFunction = () => [{ title: "DALI store · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  return loadWardrobe(request);
}

export default function AlumniStore() {
  return <WardrobePage data={useLoaderData<typeof loader>()} view="store" />;
}
