import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<true>();

export const elevatedRolesWithheld = (): boolean => storage.getStore() === true;

export const runWithoutElevatedRoles = <T>(fn: () => T): T => storage.run(true, fn);
