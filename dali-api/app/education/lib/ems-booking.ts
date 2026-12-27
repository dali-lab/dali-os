import type { EmsApprovalStatus } from "~/generated/prisma/enums";

export const EMS_ORIGIN = "https://dartmouth.emscloudservice.com";

export const EMS_APPROVAL_STATUSES = ["Confirmed", "Pending", "Denied"] as const satisfies readonly EmsApprovalStatus[];

export function isEmsApprovalStatus(value: unknown): value is EmsApprovalStatus {
  return (EMS_APPROVAL_STATUSES as readonly unknown[]).includes(value);
}

export type OfferingEmsBooking = {
  id: string;
  emsReservationId: number;
  summaryUrl: string | null;
  roomName: string;
  approvalStatus: EmsApprovalStatus;
};

export type EmsCancellationReminderItem = {
  id: string;
  emsReservationId: number;
  summaryUrl: string | null;
  roomName: string;
  sessionTitle: string;
  datetime: string | Date;
  endsAt: string | Date;
};

export const emsSummaryUrl = (link: string | null) => (link ? `${EMS_ORIGIN}${link}` : null);

export const EMS_ROOM_REQUEST_URL = `${EMS_ORIGIN}/web/RoomRequest.aspx`;
