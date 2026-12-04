import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<true>();

export const isMemberOnly = (): boolean => storage.getStore() === true;

export const runAsMemberOnly = <T>(fn: () => T): T => storage.run(true, fn);
