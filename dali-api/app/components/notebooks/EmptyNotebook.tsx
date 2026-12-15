import { NotebookRail, type NotebookView } from "~/components/notebooks/NotebookRail";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useOsChrome } from "~/components/os-chrome";

export function EmptyNotebook({ notebook }: { notebook: NotebookView }) {
  const { card } = useOsChrome();
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <NotebookRail notebook={notebook} currentId={notebook.id} />
      <div className={`${card} flex min-w-0 flex-1 flex-col items-center justify-center p-10`}>
        <EmptyState art="notebook" title="No notes yet">
          {notebook.canEdit ? "Add one from the menu." : "Notes added to this notebook show up here."}
        </EmptyState>
      </div>
    </div>
  );
}
