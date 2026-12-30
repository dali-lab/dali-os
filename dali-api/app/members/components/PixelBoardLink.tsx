import { Link, useLocation } from "react-router";
import { withNext } from "~/lib/login-next";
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
  const { pathname, search } = useLocation();
  if (!hasPixelBoard || isSelf) return null;
  return (
    <Link to={withNext(`/alumni/lab?board=${encodeURIComponent(memberId)}`, pathname + search)} className={className}>
      Leave a note
    </Link>
  );
}
