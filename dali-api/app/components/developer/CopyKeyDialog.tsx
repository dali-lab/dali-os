import { modalCardClass } from "~/components/os-chrome";
import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { CopyField } from "./CopyField";
import { DEVELOPER_DOCS, curlExample } from "./format";

const FALLBACK_ORIGIN = "https://os.dali.dartmouth.edu";

export function CopyKeyDialog({ raw, onClose }: { raw: string; onClose: () => void }) {
  const titleId = useId();
  const [origin, setOrigin] = useState(FALLBACK_ORIGIN);
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape containerClassName={modalCardClass("max-w-[420px]")}>
      <ModalHeader
        titleId={titleId}
        title="Copy your key"
        subtitle="This is the only time it's shown. If you lose it, revoke it and create another."
        onClose={onClose}
        hideClose
      />
      <div className="flex flex-col gap-5">
        <CopyField value={raw} label="API key" />
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-muted-foreground">Try it</p>
          <pre className="overflow-x-auto rounded-os-item bg-os-well px-3 py-2.5 font-mono text-xs leading-5 text-muted-foreground">
            {curlExample(origin)}
          </pre>
          <Link to={DEVELOPER_DOCS.apiKeys} className="text-sm text-os-accent-ink hover:text-os-accent-hover">
            More examples in the developer docs
          </Link>
        </div>
      </div>
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
