/** Any other address under a portal, so its layout draws "Page not found" with the sidebar still there. */
export function loader(): never {
  throw new Response("Not found", { status: 404 });
}

export default function PortalNotFound() {
  return null;
}
