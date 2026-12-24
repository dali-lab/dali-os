import { Copy } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";

export function CopyField({ value, label }: { value: string; label: string }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it by hand.");
    }
  }
  return (
    <div className="flex items-center gap-2 rounded-os-item bg-os-raised py-1.5 pl-3 pr-1.5 border border-os-container">
      <code aria-label={label} className="min-w-0 flex-1 select-all break-all font-mono text-[13px] text-foreground">
        {value}
      </code>
      <Button size="sm" variant="secondary" onClick={copy}>
        <Copy className="h-3.5 w-3.5" aria-hidden />
        Copy
      </Button>
    </div>
  );
}
