import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { redirect, Form, useActionData, useNavigation } from "react-router";
import { redirectToLogin } from "~/lib/login-next";
import type { Route } from "./+types/education.manage.new";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { runOfferingAction } from "~/education/lib/offerings.server";
import { Button } from "~/components/ui/Button";
import { OfferingFields } from "~/education/components/OfferingFields";

export const meta: Route.MetaFunction = () => [
  { title: "New offering · DALI OS" },
];

export const handle = { breadcrumbTrail: [LISTS.offerings, { label: "New offering" }] };

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/education/offerings");
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub))) return forbidden(request);

  const formData = await request.formData();
  formData.set("intent", "create-offering");
  const result = await runOfferingAction(formData, auth.user.sub);
  if ("error" in result)
    return Response.json({ error: result.error }, { status: result.status });
  return redirect(`/education/${result.id}`);
}

export default function NewOffering() {
  const actionData = useActionData<{ error?: string }>();
  const navigation = useNavigation();

  return (
    <div className="flex flex-col gap-6 max-w-reading">
      <header>
        <PageTitle>
          New offering
        </PageTitle>
        <p className="mt-2 text-sm text-muted-foreground">
          This makes a draft that only instructors and Core can see. Its page lists what to do before you open sign-up.
        </p>
      </header>

      <Form
        method="post"
        className="os-form flex flex-col gap-4 rounded-os-card bg-card p-5 border border-border"
      >
        <OfferingFields />
        {actionData?.error && (
          <p role="alert" className="text-sm text-destructive">{actionData.error}</p>
        )}
        <div>
          <Button type="submit" pending={navigation.state !== "idle"}>
            Create draft
          </Button>
        </div>
      </Form>
    </div>
  );
}
