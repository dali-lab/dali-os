import { useLoaderData } from "react-router";
import type { Route } from "./+types/core.expenses";
import { coreHandle } from "~/core/coreNav";
import { ExpensesPage } from "../components/ExpensesPage";
import { loadExpensesPage } from "./page.server";

export const meta: Route.MetaFunction = () => [{ title: "Expense review · DALI OS" }];

export const handle = coreHandle("expenses");

export function loader({ request }: Route.LoaderArgs) {
  return loadExpensesPage(request, "review");
}

export default function CoreExpensesRoute() {
  const data = useLoaderData<typeof loader>();
  return <ExpensesPage data={data} />;
}
