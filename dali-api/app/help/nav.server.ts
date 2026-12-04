import { visibleHelpArticles, type HelpViewer } from "./library.server";
import { buildHelpNav, HELP_NAV } from "./nav";

export async function loadHelpPage(viewer: HelpViewer, activeSlug: string | null) {
  const visible = await visibleHelpArticles(viewer);
  return { visible, nav: buildHelpNav(HELP_NAV, visible, activeSlug) };
}
