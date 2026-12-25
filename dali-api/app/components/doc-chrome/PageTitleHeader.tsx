import { PageTitle } from "~/components/PageTitle";
import { useEffect, useState } from "react";
import { PageIconPicker } from "~/components/doc-chrome/PageIconPicker";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { InlineEdit } from "~/components/ui/InlineEdit";

export function PageTitleHeader({
  title,
  iconEmoji,
  canEdit,
  onRename,
  onIconChange,
  className,
}: {
  title: string;
  iconEmoji: string | null;
  canEdit: boolean;
  onRename: (name: string) => void | Promise<void>;
  onIconChange: (emoji: string | null) => void;
  className?: string;
}) {
  const { pageTitle } = useOsChrome();
  const [icon, setIcon] = useState(iconEmoji);

  useEffect(() => setIcon(iconEmoji), [iconEmoji]);

  function changeIcon(next: string | null) {
    setIcon(next);
    onIconChange(next);
  }

  return (
    <div className={cn("group/header", className)}>
      {canEdit && !icon && (
        <div className="mb-1 flex h-6 items-center opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/header:opacity-100 touch:opacity-100">
          <PageIconPicker size="md" iconEmoji={null} canEdit onChange={changeIcon} />
        </div>
      )}
      <div className="flex items-center gap-2">
        {icon && <PageIconPicker size="md" iconEmoji={icon} canEdit={canEdit} onChange={changeIcon} />}
        {canEdit ? (
          <h1 className="flex min-w-0 flex-1">
            <InlineEdit
              ariaLabel="Title"
              value={title}
              placeholder="Untitled"
              maxLength={200}
              onSave={(name) => void onRename(name)}
              className={cn(pageTitle, "min-w-0 flex-1")}
            />
          </h1>
        ) : (
          <PageTitle className="truncate">{title || "Untitled"}</PageTitle>
        )}
      </div>
    </div>
  );
}
