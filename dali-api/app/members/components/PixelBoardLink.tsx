import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";

export function PixelBoardLink({
  memberId,
  hasPixelBoard,
  isSelf,
  className = buttonClasses("secondary"),
}: {
  memberId: string;
  hasPixelBoard: boolean;
  isSelf: boolean;
  className?: string;
}) {
  if (!hasPixelBoard || isSelf) return null;
  return (
    <Link to={`/alumni/lab?board=${encodeURIComponent(memberId)}`} className={className}>
      Leave a note
    </Link>
  );
}
