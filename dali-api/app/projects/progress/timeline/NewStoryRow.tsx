import { useRef, useState } from "react";
import { Select } from "~/components/ui/floating";
import { epicOptions } from "../panels/parent";
import { NameField } from "./NameField";

export function NewStoryRow({
  epics,
  onCreate,
  onClose,
}: {
  epics: { id: string; title: string }[];
  onCreate: (epicId: string, title: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [epicId, setEpicId] = useState<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const epicRef = useRef<string | undefined>(undefined);
  epicRef.current = epicId;

  async function submit(title: string): Promise<boolean> {
    const picked = epicRef.current;
    if (!picked) {
      rootRef.current?.querySelector<HTMLElement>('[aria-label="Epic"]')?.focus();
      return false;
    }
    return onCreate(picked, title);
  }

  return (
    <div ref={rootRef} className="flex min-w-0 flex-1 items-center gap-1">
      <NameField
        label="New story"
        placeholder="Story name"
        onSubmit={submit}
        onClose={() => setTimeout(() => !rootRef.current?.contains(document.activeElement) && onClose())}
      />
      <div className="w-32 shrink-0">
        <Select
          ariaLabel="Epic"
          placeholder="Pick an epic"
          value={epicId}
          buttonClassName="w-full"
          searchable
          searchPlaceholder="Search epics"
          options={epicOptions(epics)}
          onChange={setEpicId}
        />
      </div>
    </div>
  );
}
