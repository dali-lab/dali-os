import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";

export function FormConfirmation({ message }: { message: unknown }) {
  if (isEmptyBlocks(message)) return null;
  return (
    <div className="text-sm text-muted-foreground mt-2">
      <DocEditor features="notes" density="compact" editable={false} initialContent={message} />
    </div>
  );
}

export function FormDoneMessage({
  name,
  confirmationMessage,
  editing = false,
  headingClassName = "font-heading text-xl font-bold text-foreground",
}: {
  name: string;
  confirmationMessage?: unknown;
  editing?: boolean;
  headingClassName?: string;
}) {
  return (
    <>
      <h1 className={headingClassName}>{editing ? "Response updated" : "Submitted"}</h1>
      {!editing && !isEmptyBlocks(confirmationMessage) ? (
        <FormConfirmation message={confirmationMessage} />
      ) : (
        <p className="text-sm text-muted-foreground mt-2">
          {editing
            ? `Your response to "${name}" has been saved.`
            : `Your response to "${name}" has been recorded.`}
        </p>
      )}
    </>
  );
}
