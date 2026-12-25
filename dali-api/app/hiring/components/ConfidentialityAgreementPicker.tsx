import { useState } from "react";
import { Form, useSearchParams } from "react-router";
import { CheckCircle, ChevronRight } from "lucide-react";
import { Select, type SelectOption } from "~/components/ui/floating";
import { buttonClasses } from "~/components/ui/Button";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { fullName } from "~/lib/display";
import { Pill } from "~/components/ui/Pill";
import { SetupCard } from "~/hiring/components/cycle-setup/SetupCard";

export function ConfidentialityAgreementPicker({
  currentBinding,
  agreementOptions,
  signatures,
}: {
  currentBinding: any | null;
  agreementOptions: any[];
  signatures: { user: { firstName: string | null; lastName: string | null } }[];
}) {
  const [editing, setEditing] = useState(!currentBinding);
  const [signersOpen, setSignersOpen] = useState(false);
  const currentName =
    currentBinding?.confidentialityAgreementVersion?.agreement?.name ?? null;
  const currentVersion =
    currentBinding?.confidentialityAgreementVersion?.versionNumber ?? null;
  const signatureCount = signatures.length;
  const [searchParams] = useSearchParams();
  const removeBlocked = searchParams.get("notice") === "confidentiality-signed";
  const { fieldLabel } = useOsChrome();

  return (
    <SetupCard
      title="Confidentiality agreement"
      description="Everyone must sign this before seeing applications. Without one, no one can."
      action={
        currentBinding && !editing ? (
          <button type="button" onClick={() => setEditing(true)} className={buttonClasses("secondary")}>
            Change
          </button>
        ) : null
      }
    >
      {currentBinding && !editing ? (
        <div className="flex flex-col gap-2 rounded-os-item bg-popover px-4 py-3 border border-border">
          <div className="flex items-center gap-2 text-sm text-foreground">
            <CheckCircle className="size-icon text-os-green" aria-hidden />
            {currentName ?? "Set"} v{currentVersion}
          </div>
          <button
            type="button"
            onClick={() => setSignersOpen((o) => !o)}
            aria-expanded={signersOpen}
            className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronRight className={cn("size-icon-sm transition-transform", signersOpen && "rotate-90")} />
            {signatureCount} signature{signatureCount === 1 ? "" : "s"}
          </button>
          {signersOpen && (
            <ul className="ml-5 flex flex-col gap-1 text-sm">
              {signatures.length === 0 ? (
                <li className="text-muted-foreground">No one has signed yet.</li>
              ) : (
                signatures.map((sig, i) => (
                  <li key={i} className="text-foreground">
                    {fullName(sig.user) || "Unknown"}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      ) : (
        <Form method="post" className="flex flex-wrap items-end gap-3" onSubmit={() => setEditing(false)}>
          <input type="hidden" name="intent" value="set-confidentiality-agreement" />
          <div className={cn(fieldLabel, "min-w-[14rem] flex-1")}>
            Agreement
            <Select
              name="confidentialityAgreementVersionId"
              defaultValue={currentBinding?.confidentialityAgreementVersion?.id ?? ""}
              placeholder="No agreement"
              options={[
                ...(signatureCount > 0 ? [] : [{ value: "", label: "No agreement" }]),
                ...agreementOptions.flatMap((a: any) =>
                  (a.versions ?? []).map((v: any): SelectOption => ({
                    value: v.id,
                    label: `${a.name} v${v.versionNumber}`,
                  })),
                ),
              ]}
              buttonClassName="w-full"
            />
          </div>
          <button type="submit" className={buttonClasses("primary", "md")}>
            Save
          </button>
          {currentBinding && (
            <button type="button" onClick={() => setEditing(false)} className={buttonClasses("ghost", "md")}>
              Cancel
            </button>
          )}
        </Form>
      )}
      {!currentBinding && !editing && <Pill dot="waiting">No agreement, cycle data is hidden</Pill>}
      {removeBlocked && (
        <Pill dot="waiting">People have signed this agreement, so it can only be changed to another version.</Pill>
      )}
    </SetupCard>
  );
}
