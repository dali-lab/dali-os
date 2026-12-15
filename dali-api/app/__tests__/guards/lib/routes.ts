import type { RouteConfigEntry } from "@react-router/dev/routes";
import routeConfig from "~/routes";

export type RegisteredRoute = { path: string; file: string };

/** Every module registered in `app/routes.ts`, layouts included, with the URL pattern it serves. */
export async function registeredRoutes(): Promise<RegisteredRoute[]> {
  const out: RegisteredRoute[] = [];
  const walk = (entries: RouteConfigEntry[], prefix: string) => {
    for (const entry of entries) {
      const path = entry.index ? prefix : [prefix, entry.path].filter(Boolean).join("/");
      out.push({ path: `/${path}`, file: entry.file });
      if (entry.children) walk(entry.children, path);
    }
  };
  walk(await routeConfig, "");
  return out;
}

/** Route module files (relative to `app/`), sorted, each with every URL pattern that mounts it. */
export async function routeModules(): Promise<Map<string, string[]>> {
  const byFile = new Map<string, string[]>();
  for (const { path, file } of await registeredRoutes()) {
    byFile.set(file, [...(byFile.get(file) ?? []), path]);
  }
  return new Map([...byFile].sort(([a], [b]) => (a < b ? -1 : 1)));
}
