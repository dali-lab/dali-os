import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import type { FinalizeStatus } from "../lib/staffing-board";
import { STAFFING_CONTROL, STAFFING_MENU_BUTTON } from "./staffing-controls";

export function StaffingColumnHeader({
  title,
  count,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      <div className="flex min-h-[26px] items-center justify-between gap-2">
        <div className="min-w-0 truncate text-base font-medium text-foreground">{title}</div>
        {count}
      </div>
      {children}
    </div>
  );
}

export function ProjectFinalizeRow({
  projectName,
  status,
  onFinalize,
}: {
  projectName: string;
  status: FinalizeStatus;
  /** Leave out for viewers who can't finalize. */
  onFinalize?: () => void;
}) {
  return (
    <>
      <div className="flex min-h-[26px] items-center justify-between gap-2">
        <Pill size="sm" dot={status.dot}>
          {status.label}
        </Pill>
        {onFinalize &&
          (status.finalized ? (
            <Menu
              align="right"
              ariaLabel={`Actions for ${projectName}`}
              trigger={
                <IconButton label={`Actions for ${projectName}`} icon={MoreHorizontal} className={STAFFING_MENU_BUTTON} />
              }
            >
              <Menu.Item onSelect={onFinalize}>Finalize again</Menu.Item>
            </Menu>
          ) : (
            <button
              type="button"
              disabled={status.blocked !== null}
              onClick={onFinalize}
              aria-label={`Finalize ${projectName}`}
              className={STAFFING_CONTROL}
            >
              Finalize
            </button>
          ))}
      </div>
      {onFinalize && status.blocked && <p className="text-xs text-os-amber">{status.blocked}</p>}
    </>
  );
}
