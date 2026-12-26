import { Users } from "lucide-react";
import { Button } from "~/components/ui/Button";

export function PageBarShareButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="secondary" onClick={onClick} className="max-md:px-2.5">
      <Users className="size-icon" aria-hidden />
      <span className="max-md:sr-only">Share</span>
    </Button>
  );
}
