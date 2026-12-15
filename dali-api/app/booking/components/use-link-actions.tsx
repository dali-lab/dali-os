import { useCallback, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRevalidator } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { DeleteLinkDialog, type DeleteChoice } from "~/booking/components/DeleteLinkDialog";
import {
  createLinkRequest,
  deleteLinkRequest,
  linkActionRequest,
} from "~/booking/lib/host-client";
import { copyText } from "~/lib/clipboard";
import { DEFAULT_GENERAL_LINK } from "~/booking/lib/host-ui";
import type { HostLinkView } from "~/booking/lib/types";

export const editLinkPath = (id: string) => `/calendar/booking-links/${id}`;
export const BOOKING_LINKS_PATH = "/calendar/booking-links";

type DeleteTarget = Pick<HostLinkView, "id" | "title" | "upcomingCount">;

export function useLinkActions({ afterDelete }: { afterDelete?: () => void } = {}) {
  const dialog = useDialog();
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

  const copyLink = useCallback(
    async (url: string) => {
      if (await copyText(url)) toast.success("Link copied.");
      else toast.error("Couldn't copy the link. Copy it from the address on the booking page.");
    },
    [toast],
  );

  const setPaused = useCallback(
    async (id: string, paused: boolean) => {
      const result = await linkActionRequest(id, paused ? "pause" : "resume");
      if (!result.ok) return toast.error("Couldn't update the link. Try again.");
      toast.success(paused ? "Link paused." : "Link resumed.");
      revalidator.revalidate();
    },
    [toast, revalidator],
  );

  const duplicate = useCallback(
    async (id: string) => {
      const result = await linkActionRequest(id, "duplicate");
      if (!result.ok) return toast.error("Couldn't duplicate the link. Try again.");
      toast.success("Link duplicated. The copy is unlisted.");
      navigate(editLinkPath(result.link.id));
    },
    [toast, navigate],
  );

  const creatingRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const createGeneral = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    try {
      const result = await createLinkRequest(DEFAULT_GENERAL_LINK);
      if (!result.ok) return toast.error("Couldn't create the link. Try again.");
      await navigate(editLinkPath(result.link.id));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, [toast, navigate]);

  const finishDelete = useCallback(
    (cancelled: number) => {
      toast.success(cancelled > 0 ? `Link deleted. ${cancelled} meeting${cancelled === 1 ? "" : "s"} cancelled.` : "Link deleted.");
      setDeleting(null);
      if (afterDelete) afterDelete();
      else revalidator.revalidate();
    },
    [toast, afterDelete, revalidator],
  );

  const runDelete = useCallback(
    async (target: DeleteTarget, choice: DeleteChoice) => {
      const result = await deleteLinkRequest(target.id, choice);
      if (!result.ok) return toast.error("Couldn't delete the link. Try again.");
      finishDelete(result.cancelled);
    },
    [toast, finishDelete],
  );

  const requestDelete = useCallback(
    async (target: DeleteTarget) => {
      if (target.upcomingCount > 0) return setDeleting(target);
      const ok = await dialog.confirm({
        title: `Delete ${target.title}?`,
        description: "The link stops working right away. Pausing the link instead stops new bookings and keeps the address.",
        confirmLabel: "Delete link",
        tone: "destructive",
      });
      if (ok) await runDelete(target, { upcoming: "keep", note: null });
    },
    [dialog, runDelete],
  );

  const dialogNode: ReactNode = deleting ? (
    <DeleteLinkDialog
      title={deleting.title}
      upcomingCount={deleting.upcomingCount}
      onClose={() => setDeleting(null)}
      onConfirm={(choice) => runDelete(deleting, choice)}
      onPause={() => {
        const id = deleting.id;
        setDeleting(null);
        void setPaused(id, true);
      }}
    />
  ) : null;

  return { copyLink, setPaused, duplicate, createGeneral, creating, requestDelete, dialogNode };
}
