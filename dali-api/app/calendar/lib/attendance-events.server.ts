import { publish } from "~/lib/realtime-bus.server";

export const attendanceTopic = (meetingId: string) => `meeting-attendance:${meetingId}`;

export function publishAttendanceChange(meetingId: string): void {
  publish(attendanceTopic(meetingId));
}
