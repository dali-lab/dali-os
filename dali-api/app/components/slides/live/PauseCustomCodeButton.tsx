import { Code2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useCustomCodePaused } from "~/components/slides/deck/pause-custom-code";

export function PauseCustomCodeButton() {
  const [paused, setPaused] = useCustomCodePaused();
  return (
    <Button variant="ghost" size="sm" aria-pressed={paused} onClick={() => setPaused(!paused)}>
      <Code2 className="size-icon-sm" aria-hidden />
      {paused ? "Resume custom code" : "Pause custom code"}
    </Button>
  );
}
