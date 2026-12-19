import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";

export function PixelBoardLink({ memberId, hasPixelBoard, isSelf }: { memberId: string; hasPixelBoard: boolean; isSelf: boolean }) {
  if (!hasPixelBoard || isSelf) return null;
  return (
    <Link to={`/alumni/lab?board=${encodeURIComponent(memberId)}`} className={buttonClasses("secondary", "sm")}>
      Leave a note
    </Link>
  );
}
