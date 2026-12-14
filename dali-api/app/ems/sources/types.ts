import type { Prisma } from "~/generated/prisma/client";
import type { BookingRequest } from "~/ems/booking-request";

export type EmsBookableSummary = {
  id: string;
  title: string;
  type: string;
  sessionCount: number;
  unbookedCount: number;
  firstSessionAt: string | null;
};

export type EmsBookable = {
  id: string;
  title: string;
  headcount: number;
  sessions: BookingRequest[];
};

export type EmsLinkField = "educationSessionId";

export interface EmsBookingSource {
  kind: string;
  linkField: EmsLinkField;
  canUse(userId: string, request?: Request): Promise<boolean>;
  list(now?: Date): Promise<EmsBookableSummary[]>;
  get(id: string): Promise<EmsBookable | null>;
  sessionIdsBelongTo(id: string, sessionIds: string[]): Promise<boolean>;
  applyRoom(tx: Prisma.TransactionClient, sessionId: string, roomName: string): Promise<void>;
}
