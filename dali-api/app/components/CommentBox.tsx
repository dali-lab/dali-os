import { MentionTextInput } from "~/components/MentionTextInput";
import { Button } from "~/components/ui/Button";

/** Where someone writes a comment: a box for a few lines, and Comment under it. */
export function CommentBox({
  value,
  onChange,
  onPost,
  pending,
  maxLength,
  error,
}: {
  value: string;
  onChange: (next: string) => void;
  onPost: () => void;
  pending: boolean;
  maxLength: number;
  error?: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <MentionTextInput
        multiline
        rows={2}
        ariaLabel="Write a comment"
        value={value}
        onChange={onChange}
        maxLength={maxLength}
        placeholder="Write a comment. Type @ to mention someone."
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button variant="secondary" onClick={onPost} disabled={!value.trim() || pending}>
          Comment
        </Button>
      </div>
    </div>
  );
}
