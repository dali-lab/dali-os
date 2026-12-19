import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { IconButton } from "~/components/ui/IconButton";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import type { MemberCardModel } from "../lib/staffing-board";
import { BidPanelBody, type BidPanelMember } from "./BidPanelBody";

type BoardProject = { id: string; name: string; iconEmoji?: string | null };
type BidMember = BidPanelMember & {
  preferences: React.ComponentProps<typeof BidPanelBody>["preferences"];
  bidFields?: React.ComponentProps<typeof BidPanelBody>["bidFields"];
};

export function bidOrder(cards: readonly Pick<MemberCardModel, "userId">[], known: (userId: string) => boolean): string[] {
  const ids: string[] = [];
  for (const card of cards) {
    if (known(card.userId) && !ids.includes(card.userId)) ids.push(card.userId);
  }
  return ids;
}

export function bidAfterPlace(
  cards: readonly Pick<MemberCardModel, "userId" | "columnKey">[],
  userId: string,
  known: (userId: string) => boolean,
): string | null {
  const column = cards.find((c) => c.userId === userId)?.columnKey;
  if (column === undefined) return null;
  const inColumn = cards.filter((c) => c.columnKey === column && known(c.userId));
  const at = inColumn.findIndex((c) => c.userId === userId);
  const rest = inColumn.filter((c) => c.userId !== userId);
  return (rest[at] ?? rest[at - 1])?.userId ?? null;
}

type Props = {
  cards: readonly MemberCardModel[];
  getMember: (userId: string) => BidMember | undefined;
  projectNames: Record<string, string>;
  boardProjects: BoardProject[];
  assignedProjectIds: (userId: string) => string[];
  staffedCounts: Record<string, number>;
  canManage: boolean;
  onPlace: (userId: string, projectId: string) => void;
};

export function BidModal({
  cards,
  getMember,
  projectNames,
  boardProjects,
  assignedProjectIds,
  staffedCounts,
  canManage,
  onPlace,
}: Props) {
  const { id, open, close } = useRecordPanel("bid");
  const order = useMemo(() => bidOrder(cards, (u) => getMember(u) !== undefined), [cards, getMember]);
  const member = id ? getMember(id) : undefined;
  if (!id || !member) return null;
  const at = order.indexOf(id);
  const name = `${member.firstName} ${member.lastName}`;
  const nav =
    at < 0
      ? undefined
      : {
          position: `${at + 1} of ${order.length}`,
          prev: at > 0 ? () => open(order[at - 1]!) : undefined,
          next: at < order.length - 1 ? () => open(order[at + 1]!) : undefined,
        };

  function place(projectId: string) {
    onPlace(id!, projectId);
    const next = bidAfterPlace(cards, id!, (u) => getMember(u) !== undefined);
    if (next) open(next);
    else close();
  }

  return (
    <Modal open onClose={close} labelledBy="bid-modal-title" containerClassName={modalCardClass("max-w-2xl")}>
      <ModalHeader
        titleId="bid-modal-title"
        title={<span className="sr-only">{name}</span>}
        onClose={close}
        actions={
          nav && (
            <>
              <span className="mr-1 text-xs tabular-nums text-muted-foreground">{nav.position}</span>
              <IconButton label="Previous" icon={ChevronLeft} disabled={!nav.prev} onClick={nav.prev} />
              <IconButton label="Next" icon={ChevronRight} disabled={!nav.next} onClick={nav.next} />
            </>
          )
        }
      />
      <BidPanelBody
        key={id}
        member={member}
        preferences={member.preferences}
        bidFields={member.bidFields ?? []}
        projectNames={projectNames}
        boardProjects={boardProjects}
        assignedProjectIds={assignedProjectIds(id)}
        staffedCounts={staffedCounts}
        canManage={canManage}
        onPlace={place}
      />
    </Modal>
  );
}
