import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoTeachingState() {
  return (
    <EmptyState art="easel" title="Nothing to teach yet">
      Offerings you instruct show up here.
    </EmptyState>
  );
}

export function NoCertificateTemplatesState({ uploading, onUpload }: { uploading: boolean; onUpload: () => void }) {
  return (
    <EmptyState
      art="certificate"
      title="No certificate templates yet"
      actions={
        <Button type="button" size="sm" disabled={uploading} onClick={onUpload}>
          Upload background
        </Button>
      }
    >
      A template starts from a background image. Templates show up here.
    </EmptyState>
  );
}

export function CeCreditNoTermState() {
  return (
    <EmptyState art="term-calendar" title="No term selected">
      Pick a term to see your CE credit.
    </EmptyState>
  );
}

export function CeCreditExemptState() {
  return (
    <EmptyState art="shield-check" title="You're exempt">
      Full-time staff and alumni don't need CE credit.
    </EmptyState>
  );
}
