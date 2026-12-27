/** Read once when the calendar opens, then taken off the URL without telling the router. */
export const ONE_VISIT_PARAMS = ["compose", "project", "invite", "calendar_linked", "calendar_link_error"];

export function dropOneVisitParams(params: URLSearchParams): URLSearchParams {
  for (const name of ONE_VISIT_PARAMS) params.delete(name);
  return params;
}
