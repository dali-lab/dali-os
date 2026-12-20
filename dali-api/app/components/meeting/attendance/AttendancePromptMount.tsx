import { AttendanceModal } from "./AttendanceModal";
import { useAttendancePrompt } from "./useAttendancePrompt";

/** The +5 min "Who made it?" modal on a meeting note. Renders nothing unless this viewer wins the claim. */
export function AttendancePromptMount({
  meetingId,
  occurrenceStart,
  canMark,
  selfCheckIn,
}: {
  meetingId: string;
  occurrenceStart: string;
  canMark: boolean;
  selfCheckIn: boolean;
}) {
  const prompt = useAttendancePrompt({ meetingId, occurrenceStart, enabled: canMark && !selfCheckIn });
  if (!prompt.data) return null;
  return (
    <AttendanceModal
      open={prompt.open}
      panel={prompt.data.panel}
      canScan={prompt.data.canScan}
      onClose={prompt.close}
      onPanel={prompt.setPanel}
      onRefresh={prompt.refresh}
    />
  );
}
