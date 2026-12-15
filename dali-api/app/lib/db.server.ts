import { Pool } from "pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { deferHooksInTransactions, runOrDeferDbOperationHooks } from "~/lib/db-transaction-hooks.server";
import { poolConfig, watchPoolWaits } from "~/lib/db-pool";
import { isProjectListOperation, withStandardProjectsOnly } from "~/lib/project-kind-filter";
import { isPeopleListOperation, withoutServiceUsers } from "~/lib/service-user-filter";

// Re-export the Prisma namespace through this module so callers can reach
// runtime values like `Prisma.DbNull` without a direct value-import of the
// generated client. The unit-test job doesn't run `prisma generate`, but tests
// mock `~/lib/db.server` (resolvable) — so routing the namespace through here keeps
// those modules loadable in CI. See app/lib/__mocks__/db.ts for the stub.
export { Prisma } from "../generated/prisma/client.js";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

function createPrismaClient(): PrismaClient {
  const pool = new Pool(poolConfig());
  watchPoolWaits(pool);
  const adapter = new PrismaPg(pool, { disposeExternalPool: true });
  // A query-only extension leaves the client API unchanged, and its extended
  // type is heavy enough to exhaust tsc, so it is typed as the plain client.
  const client = new PrismaClient({ adapter }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          let scoped: unknown = args;
          if (isProjectListOperation(model, operation)) scoped = withStandardProjectsOnly(args as never);
          else if (isPeopleListOperation(model, operation)) scoped = withoutServiceUsers(model as "User" | "DALIMember", args as never);
          const result = await query(scoped as never);
          runOrDeferDbOperationHooks(model, operation);
          return result;
        },
      },
    },
  });
  return deferHooksInTransactions(client) as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

// On HMR, dispose the old client so Vite can close the module runner cleanly
if (import.meta.hot) {
  import.meta.hot.dispose(async () => {
    await prisma.$disconnect();
    delete (globalForPrisma as any).prisma;
  });
}
