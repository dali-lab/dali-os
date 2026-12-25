import { ProjectIcon } from "~/components/ProjectIcon";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Popover } from "~/components/ui/floating";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";

// Notion-style project icon picker. Mirrors the document PageIconPicker: a small
// curated emoji grid plus a native input that accepts any pasted/typed emoji
// (no emoji-picker dependency in the repo). Persisted by the host via onChange.
const CURATED = [
  "🚀", "🎯", "💡", "🧭", "🗺️", "🎨", "🖌️", "🧠",
  "📱", "💻", "🕹️", "🔬", "🧪", "🧩", "🏗️", "🌱",
  "🔥", "⭐", "❤️", "⚡", "📊", "📈", "🤖", "🛰️",
  "🌍", "🎓", "🏆", "🔧", "⚙️", "📦", "🧰", "🔗",
];

export function ProjectIconPicker({
  iconEmoji,
  editing,
  onChange,
}: {
  iconEmoji: string | null;
  editing: boolean;
  onChange: (emoji: string | null) => void;
}) {
  // Read-only view: show the icon (with its neutral fallback glyph).
  if (!editing) return <ProjectIcon iconEmoji={iconEmoji} size="lg" />;

  return (
    <Popover
      ariaLabel="Project icon"
      trigger={
        <button
          type="button"
          title={iconEmoji ? "Change icon" : "Add icon"}
          className={cn(
            iconEmoji
              ? "text-2xl leading-none hover:opacity-80"
              : "rounded-lg border border-dashed px-2 py-1 text-xs touch:min-h-[40px]",
            !iconEmoji && "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          {iconEmoji ?? "Add icon"}
        </button>
      }
      panelClassName="w-max p-2"
    >
      {(close) => (
        <IconChoices
          iconEmoji={iconEmoji}
          onPick={(emoji) => {
            onChange(emoji);
            close();
          }}
        />
      )}
    </Popover>
  );
}

function IconChoices({ iconEmoji, onPick }: { iconEmoji: string | null; onPick: (emoji: string | null) => void }) {
  return (
    <>
      <div className="grid grid-cols-8 gap-1">
        {CURATED.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onPick(emoji)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-lg hover:bg-muted touch:h-[40px] touch:w-[40px]"
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <TextInput
          size="sm"
          defaultValue={iconEmoji ?? ""}
          maxLength={8}
          placeholder="Paste emoji"
          aria-label="Custom emoji"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            onPick((e.target as HTMLInputElement).value.trim() || null);
          }}
          className="w-24"
        />
        {iconEmoji && (
          <Button variant="ghost" size="sm" onClick={() => onPick(null)}>
            Remove
          </Button>
        )}
      </div>
    </>
  );
}

/** The same choices in a dialog, for "Add icon" in the project's menu. */
export function ProjectIconDialog({
  iconEmoji,
  onChange,
  onClose,
}: {
  iconEmoji: string | null;
  onChange: (emoji: string | null) => void;
  onClose: () => void;
}) {
  return (
    <Modal open onClose={onClose} labelledBy="project-icon-title" containerClassName={modalCardClass("small")}>
      <ModalHeader titleId="project-icon-title" title="Project icon" onClose={onClose} />
      <IconChoices
        iconEmoji={iconEmoji}
        onPick={(emoji) => {
          onChange(emoji);
          onClose();
        }}
      />
    </Modal>
  );
}
