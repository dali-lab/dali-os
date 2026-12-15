import { useFetcher } from "react-router";
import { ArrowRightLeft, Copy, MoreHorizontal, Trash2 } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { Menu } from "~/components/ui/floating";

export interface JourneyMoveTarget {
  id: string;
  slug: string;
  name: string;
}

/** The journey list row's menu: copy it, move it to another domain, or delete it. */
export function JourneyRowActions({
  journeyId,
  title,
  canDuplicate,
  canManage,
  moveTargets,
}: {
  journeyId: string;
  title: string;
  canDuplicate: boolean;
  canManage: boolean;
  moveTargets: JourneyMoveTarget[];
}) {
  const fetcher = useFetcher();
  const dialog = useDialog();
  const submit = (fields: Record<string, string>) => fetcher.submit({ journeyId, ...fields }, { method: "post" });
  const canMove = canManage && moveTargets.length > 0;
  if (!canDuplicate && !canManage) return null;

  return (
    <Menu align="right" ariaLabel={`Actions for ${title}`} trigger={<IconButton label={`Actions for ${title}`} icon={MoreHorizontal} />}>
      {canDuplicate && (
        <Menu.Item icon={<Copy className="h-4 w-4" />} onSelect={() => submit({ intent: "duplicate" })}>
          Duplicate
        </Menu.Item>
      )}
      {canMove && (
        <Menu.Sub label="Move to" icon={<ArrowRightLeft className="h-4 w-4" />}>
          {moveTargets.map((t) => (
            <Menu.Item key={t.id} onSelect={() => submit({ intent: "move", domainId: t.id })}>
              {t.name}
            </Menu.Item>
          ))}
        </Menu.Sub>
      )}
      {canManage && (
        <>
          <Menu.Separator />
          <Menu.Item
            destructive
            icon={<Trash2 className="h-4 w-4" />}
            onSelect={async () => {
              const ok = await dialog.confirm({
                title: `Delete ${title}?`,
                description: "It disappears for everyone, along with learners' progress.",
                confirmLabel: "Delete journey",
                tone: "destructive",
              });
              if (ok) submit({ intent: "delete" });
            }}
          >
            Delete
          </Menu.Item>
        </>
      )}
    </Menu>
  );
}
