import { PageTitle } from "~/components/PageTitle";
import { useEffect, useRef } from "react";
import { redirect, useFetcher, useLoaderData } from "react-router";
import type { Route } from "./+types/core.slack";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { coreHandle } from "~/core/coreNav";
import { getCoreChannelId, saveCoreChannel } from "~/core/lib/core-channel.server";
import { useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { FormField } from "~/components/ui/FormField";
import { SaveBar } from "~/components/ui/SaveBar";
import { useToast } from "~/components/ui/toast";
import { useFormDirty } from "~/hooks/useFormDirty";
import { cn } from "~/lib/cn";

export const handle = coreHandle("slack");

export const meta: Route.MetaFunction = () => [{ title: "Slack · Core · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub, request))) return redirect("/");
  return { channelId: await getCoreChannelId() };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ ok: false, error: "Sign in again." }, { status: 401 });
  if (!(await isCore(auth.user.sub, request))) {
    return Response.json({ ok: false, error: "Only Core can change this." }, { status: 403 });
  }
  const form = await request.formData();
  const result = await saveCoreChannel(String(form.get("channel") ?? ""));
  return Response.json(result, { status: result.ok ? 200 : 400 });
}

type SaveResult = { ok: boolean; error?: string };

export default function CoreSlackPage() {
  const { channelId } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<SaveResult>();
  const toast = useToast();
  const os = useOsChrome();
  const saving = fetcher.state !== "idle";
  const result = saving ? null : (fetcher.data ?? null);
  const form = useFormDirty({ saving, error: result && !result.ok ? (result.error ?? "Couldn't save that channel.") : null });

  useEffect(() => {
    if (result?.ok) toast.success("Saved");
  }, [result, toast]);

  const { dirty, discard } = form;
  const shown = useRef<SaveResult | null>(null);
  useEffect(() => {
    if (dirty || !result?.ok || shown.current === result) return;
    shown.current = result;
    discard();
  }, [dirty, result, discard]);

  return (
    <fetcher.Form
      key={form.formKey}
      ref={form.formRef}
      method="post"
      className="os-form flex max-w-reading flex-col gap-4"
    >
      <PageTitle hidden>Slack</PageTitle>
      <section className={cn(os.panel, os.panelPad, "flex flex-col gap-4")}>
        <div>
          <SectionHeading title="Core channel" />
          <p className="text-sm text-muted-foreground">
            Links to Core meeting notes show a picture of the notes in this channel, and only the title and date
            anywhere else. Everyone in the channel can read the picture, so pick a private channel that only Core is in.
          </p>
        </div>
        <FormField
          label="Channel link"
          name="channel"
          defaultValue={channelId ?? ""}
          invalid={!!form.error}
          hint="In Slack, right-click the channel, choose Copy link, and paste it here. Leave it empty to turn the picture off."
        />
      </section>
      <SaveBar dirty={form.dirty} changed={form.changed} saving={saving} error={form.error} onDiscard={form.discard} />
    </fetcher.Form>
  );
}
