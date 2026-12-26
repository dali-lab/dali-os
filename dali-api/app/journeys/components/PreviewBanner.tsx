import { Link } from "react-router";
import { Eye, Pencil } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";

export function PreviewBanner({ editHref }: { editHref: string }) {
  return (
    <Notice
      icon={Eye}
      className="shrink-0"
      action={
        <Link to={editHref} className={buttonClasses("secondary", "sm")}>
          <Pencil className="size-icon-sm" aria-hidden />
          Back to editor
        </Link>
      }
    >
      <span className="font-semibold">Learner preview.</span> You're seeing the saved draft with every module open.
      Nothing you do here is saved.
    </Notice>
  );
}
