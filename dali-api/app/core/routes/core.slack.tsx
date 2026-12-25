import { PageTitle } from "~/components/PageTitle";
import { useEffect, useState } from "react";
import { redirect, useFetcher, useLoaderData } from "react-router";
import type { Route } from "./+types/core.slack";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { coreHandle } from "~/core/coreNav";
import { getCoreChannelId, saveCoreChannel } from "~/core/lib/core-channel.server";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { useToast } from "~/components/ui/toast";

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

export default function CoreSlackPage() {
  const { channelId } = useLoaderData<typeof loader>();
  const [channel, setChannel] = useState(channelId ?? "");
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const toast = useToast();

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) toast.success("Saved");
  }, [fetcher.state, fetcher.data, toast]);
  useEffect(() => setChannel(channelId ?? ""), [channelId]);

  const error = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  return (
    <div className="max-w-reading">
      <PageTitle hidden>Slack</PageTitle>
      <p className="text-sm text-muted-foreground">
        Links to Core meeting notes show a picture of the notes in this channel, and only the title and date anywhere
        else. Everyone in the channel can read the picture, so pick a private channel that only Core is in.
      </p>
      <fetcher.Form method="post" className="mt-6 flex flex-col items-start gap-4">
        <FormField
          className="w-full"
          label="Core channel"
          name="channel"
          value={channel}
          onChange={setChannel}
          invalid={!!error}
          hint="In Slack, right-click the channel, choose Copy link, and paste it here. Leave it empty to turn the picture off."
        />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={fetcher.state !== "idle"}>Save</Button>
      </fetcher.Form>
    </div>
  );
}
