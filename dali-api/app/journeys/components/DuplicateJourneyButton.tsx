import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Copy } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { editPath } from "~/journeys/lib/paths";

export function DuplicateJourneyButton({
  domainSlug,
  journeyId,
  size = "md",
  disabled = false,
  title = "Make your own unpublished copy to edit",
}: {
  domainSlug: string;
  journeyId: string;
  size?: "sm" | "md";
  disabled?: boolean;
  title?: string;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const toast = useToast();
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data && !fetcher.data.ok) {
      toast.error(fetcher.data.error ?? "That journey couldn't be duplicated. Try again.");
    }
  }, [fetcher.state, fetcher.data, toast]);

  return (
    <button
      type="button"
      onClick={() =>
        fetcher.submit(
          { intent: "duplicate" },
          { method: "post", encType: "application/json", action: editPath(domainSlug, journeyId) },
        )
      }
      disabled={disabled || busy}
      title={title}
      className={buttonClasses("secondary", size)}
    >
      <Copy className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden />
      {busy ? "Duplicating…" : "Duplicate"}
    </button>
  );
}
