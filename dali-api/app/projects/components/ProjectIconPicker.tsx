import { ProjectIcon } from "~/components/ProjectIcon";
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
  tone = "default",
}: {
  iconEmoji: string | null;
  editing: boolean;
  onChange: (emoji: string | null) => void;
  tone?: "default" | "band";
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
            !iconEmoji &&
              (tone === "band"
                ? "border-os-band-line text-os-on-band-meta hover:text-os-on-band"
                : "border-border text-muted-foreground hover:text-foreground"),
          )}
        >
          {iconEmoji ?? "Add icon"}
        </button>
      }
      panelClassName="w-max p-2"
    >
      {(close) => (
        <>
          <div className="grid grid-cols-8 gap-1">
            {CURATED.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onChange(emoji);
                  close();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-md text-lg hover:bg-muted"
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
                const v = (e.target as HTMLInputElement).value.trim();
                onChange(v || null);
                close();
              }}
              className="w-24"
            />
            {iconEmoji && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  close();
                }}
                className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Remove
              </button>
            )}
          </div>
        </>
      )}
    </Popover>
  );
}
