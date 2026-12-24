import { Button } from "~/components/ui/Button";
import { Spinner } from "~/components/ui/Spinner";

export function InterviewSlotsNotice({
  status,
  emptyMessage,
  onRetry,
}: {
  status: "loading" | "error" | "empty";
  emptyMessage: string;
  onRetry: () => void;
}) {
  return (
    <div className="px-6 py-8 rounded-os-card bg-os-card text-center mb-8 border border-os-container">
      {status === "loading" ? (
        <div className="flex justify-center">
          <Spinner label="Loading interview times" size="lg" />
        </div>
      ) : status === "error" ? (
        <div className="flex flex-col items-center gap-3">
          <p className="text-muted-foreground">Interview times couldn't be loaded.</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">{emptyMessage}</p>
      )}
    </div>
  );
}
