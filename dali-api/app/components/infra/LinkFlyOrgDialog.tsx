import { useEffect, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { FormField } from "~/components/ui/FormField";
import { Combobox } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { matchProjectToOrg } from "~/lib/infra/infra-scope";
import { plural } from "./format";

const TITLE_ID = "link-fly-org-title";
const ORG_SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

type Project = { projectId: string; name: string; flyOrgSlug: string | null };
type Result = { ok?: boolean; error?: string; apps?: number; wholeOrg?: boolean | null };

export function LinkFlyOrgDialog({
  open,
  onClose,
  projects,
  initialOrg = "",
  initialProjectId = "",
}: {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  initialOrg?: string;
  initialProjectId?: string;
}) {
  const fetcher = useFetcher<Result>();
  const revalidator = useRevalidator();
  const toast = useToast();
  const { actionBtnPrimary } = useOsChrome();
  const [org, setOrg] = useState("");
  const [token, setToken] = useState("");
  const [projectId, setProjectId] = useState("");
  const [picked, setPicked] = useState(false);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (!open) return;
    setOrg(initialOrg);
    setToken("");
    setProjectId(initialProjectId);
    setPicked(Boolean(initialProjectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data?.ok) return;
    const apps = plural(fetcher.data.apps ?? 0, "app");
    const name = projects.find((p) => p.projectId === projectId)?.name;
    toast.success(name ? `Linked ${org} to ${name}, ${apps}` : `Saved the token for ${org}, ${apps}`);
    revalidator.revalidate();
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  const linkable = projects.filter((p) => !p.flyOrgSlug || p.flyOrgSlug === org);

  function changeOrg(next: string) {
    const slug = next.trim().toLowerCase();
    setOrg(slug);
    if (!picked) setProjectId(matchProjectToOrg(slug, linkable)?.projectId ?? "");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    fetcher.submit(
      { orgSlug: org, token, ...(projectId ? { projectId } : {}) },
      { method: "POST", action: "/api/infra/fly-org", encType: "application/json" },
    );
  }

  const orgValid = ORG_SLUG.test(org);
  const error = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;

  return (
    <Modal open={open} onClose={onClose} labelledBy={TITLE_ID} disableEscape={busy}>
      <ModalHeader
        titleId={TITLE_ID}
        title="Link a Fly org"
        subtitle="Every app in the org shows under the project. An org other projects already use keeps its picked apps."
        onClose={onClose}
      />
      <form onSubmit={submit} className="os-form flex flex-col gap-4">
        <FormField
          label="Org"
          value={org}
          onChange={changeOrg}
          placeholder="dali-lab-48"
          hint="The slug in the org's Fly dashboard address."
          mono
          autoFocus
        />
        <FormField
          label="Org token"
          type="password"
          value={token}
          onChange={setToken}
          placeholder="FlyV1 …"
          hint="Checked against Fly before it's saved."
        />
        {orgValid && (
          <a
            href={`https://fly.io/dashboard/${org}/tokens`}
            target="_blank"
            rel="noreferrer"
            className="-mt-2 text-xs text-os-grey underline"
          >
            Create an org token in Fly
          </a>
        )}
        <div className="os-field-group">
          <span className="os-field-label">Project</span>
          <Combobox
            ariaLabel="Project"
            value={projectId}
            options={[
              { value: "", label: "None, only save the token" },
              ...linkable.map((p) => ({ value: p.projectId, label: p.name })),
            ]}
            onChange={(v) => {
              setProjectId(v);
              setPicked(true);
            }}
            placeholder="None, only save the token"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <ModalFooter onCancel={onClose} cancelDisabled={busy}>
          <button
            type="submit"
            disabled={busy || !orgValid || !token.trim()}
            className={cn(actionBtnPrimary, "disabled:opacity-50")}
          >
            {busy ? "Checking…" : projectId ? "Link" : "Save token"}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
