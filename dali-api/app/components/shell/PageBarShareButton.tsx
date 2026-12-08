import { Users } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { PAGE_BAR_BUTTON } from "~/components/shell/PageBar";

export function PageBarShareButton({ onClick }: { onClick: () => void }) {
  return (
    <Tooltip content="Share">
      <button type="button" onClick={onClick} aria-label="Share" className={PAGE_BAR_BUTTON}>
        <Users className="h-[18px] w-[18px]" />
      </button>
    </Tooltip>
  );
}
