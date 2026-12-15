import { redirect } from "react-router";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { DEVELOPER_DOCS_ACCESS } from "~/lib/developer-access";
import { DOC_NAV, docPages } from "~/docs/library";
import { buildNavModel } from "~/docs/model";
import { visibleHelpArticles, type HelpViewer } from "./library.server";
import { buildHelpNav, HELP_NAV } from "./nav";

export async function loadHelpNav(viewer: HelpViewer, active: { article?: string | null; doc?: string | null } = {}) {
  const visible = await visibleHelpArticles(viewer);
  const developer = DEVELOPER_DOCS_ACCESS.allow(viewer.roles) ? buildNavModel(DOC_NAV, docPages(), active.doc ?? "") : [];
  return { visible, nav: buildHelpNav(HELP_NAV, visible, active.article ?? null, developer, { core: viewer.roles.isCore }) };
}

export const loadHelpPage = (viewer: HelpViewer, activeSlug: string | null) => loadHelpNav(viewer, { article: activeSlug });

export async function requireHelpPage(request: Request, activeSlug: string | null) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) throw redirect("/portal");
  const roles = await getUserRoles(auth.user.sub, request);
  return loadHelpPage({ userId: auth.user.sub, roles, request }, activeSlug);
}
