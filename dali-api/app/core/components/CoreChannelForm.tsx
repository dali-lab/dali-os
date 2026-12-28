import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { FormField } from "~/components/ui/FormField";
import { SaveBar } from "~/components/ui/SaveBar";
import { useToast } from "~/components/ui/toast";
import { useFormDirty } from "~/hooks/useFormDirty";
import { cn } from "~/lib/cn";

type SaveResult = { ok: boolean; error?: string };

export function CoreChannelForm({ channelId }: { channelId: string | null }) {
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
    <fetcher.Form key={form.formKey} ref={form.formRef} method="post" className="os-form flex flex-col gap-4">
      <section className={cn(os.panel, os.panelPad, "flex flex-col gap-4")}>
        <div>
          <SectionHeading title="Slack" />
          <p className="text-sm text-muted-foreground">
            Links to Core meeting notes show a picture of the notes in this channel, and only the title and date
            anywhere else. Everyone in the channel can read the picture, so pick a private channel that only Core is in.
          </p>
        </div>
        <FormField
          label="Core channel link"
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
