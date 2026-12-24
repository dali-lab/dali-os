import { PageTitle } from "~/components/PageTitle";
import { redirect, Form, useActionData, useNavigation } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { redirectToLogin } from "~/lib/login-next";
import type { Route } from "./+types/education.manage.new";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { runOfferingAction } from "~/education/lib/offerings.server";
import { Button } from "~/components/ui/Button";
import { OfferingFields } from "~/education/components/OfferingFields";

export const meta: Route.MetaFunction = () => [
  { title: "New Offering · DALI OS" },
];

export const handle = {
  // Offering pages name themselves in their own headers, so the trail above
  // them only repeated where you already are.
  hideBreadcrumbs: true,
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  // Creating an offering is Core-only — an instructor (member or external) lands
  // back on their manageable list.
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
  return redirect(`/education/manage/${result.id}`);
}

export default function NewOffering() {
  const chrome = useOsChrome();
  const actionData = useActionData<{ error?: string }>();
  const navigation = useNavigation();

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <header>
        <PageTitle>
          New offering
        </PageTitle>
        <p className="mt-2 text-sm text-os-grey">
          Offerings start as drafts. Add sessions, a description, and an
          application form, then publish when it&apos;s ready to appear in the
          catalog.
        </p>
      </header>

      <Form
        method="post"
        className="os-form flex flex-col gap-4 rounded-os-card bg-os-card p-5 border border-os-container"
      >
        <OfferingFields />
        {actionData?.error && (
          <p className="text-sm text-destructive">{actionData.error}</p>
        )}
        <div>
          <Button type="submit" disabled={navigation.state !== "idle"}>
            Create draft
          </Button>
        </div>
      </Form>
    </div>
  );
}
