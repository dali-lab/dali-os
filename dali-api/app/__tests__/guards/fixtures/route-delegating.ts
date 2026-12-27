import { loadFixturePage } from "./guard-helper.server";
export { action } from "./route-guarded";

export async function loader({ request }: { request: Request }) {
  const page = await loadFixturePage(request);
  return { page };
}
