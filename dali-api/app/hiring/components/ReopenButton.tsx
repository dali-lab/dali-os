import { Button } from "~/components/ui/Button";

export function ReopenButton({
  canReopen,
  reopening,
  onReopen,
}: {
  canReopen: boolean
  reopening: boolean
  onReopen: () => void
}) {
  if (!canReopen) return null
  return (
    <Button onClick={onReopen} pending={reopening} variant="secondary">
      Reopen
    </Button>
  )
}
