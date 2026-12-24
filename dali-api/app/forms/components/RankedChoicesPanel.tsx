import { useState } from "react";
import { useFetcher } from "react-router";
import { Plus, X } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { MultiSelect, Select } from "~/components/ui/floating";
import {
  RANKED_CHOICE_TYPES,
  rankedBlocksProblem,
  suggestRankedBlocks,
  type RankedBlock,
} from "~/forms/lib/ranked-blocks";
import type { Question } from "~/types";

// Which choices a response editor lets Core reorder as whole blocks: each
// choice question and the questions that explain it.
export function RankedChoicesPanel({
  formId,
  questions,
  blocks: saved,
}: {
  formId: string;
  questions: Question[];
  blocks: RankedBlock[];
}) {
  const { heading, formTrigger } = useOsChrome();
  const fetcher = useFetcher<{ ok?: true; error?: string }>();
  const [blocks, setBlocks] = useState<RankedBlock[]>(saved);
  const dirty = JSON.stringify(blocks) !== JSON.stringify(saved);
  const answerable = questions.filter((q) => q.type !== "pageBreak" && q.type !== "info");
  const choiceOptions = answerable
    .filter((q) => RANKED_CHOICE_TYPES.includes(q.type))
    .map((q) => ({ value: q.key, label: q.data.label }));
  const followUpOptions = answerable.map((q) => ({ value: q.key, label: q.data.label }));
  const problem = blocks.length > 0 ? rankedBlocksProblem(blocks, questions) : null;
  const suggestion = suggestRankedBlocks(questions);
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;
  const update = (i: number, next: Partial<RankedBlock>) =>
    setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...next } : b)));
  const byQuestionOrder = (keys: string[]) =>
    answerable.map((q) => q.key).filter((k) => keys.includes(k));

  return (
    <div className="flex flex-col gap-3">
      <span className={heading}>Ranked choices</span>
      <span className="text-xs text-os-grey">
        When Core edits a response, these choices can be reordered. Each choice moves with its answers.
      </span>
      {blocks.length === 0 && suggestion.length > 0 && (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => setBlocks(suggestion)}>
          Fill in from this form
        </Button>
      )}
      <ol className="flex flex-col gap-3">
        {blocks.map((block, i) => (
          <li key={i} className="flex flex-col gap-2 rounded-os-item bg-os-raised p-3 border border-os-container">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">Choice {i + 1}</span>
              <IconButton
                label={`Remove choice ${i + 1}`}
                icon={X}
                className="ml-auto"
                onClick={() => setBlocks((bs) => bs.filter((_, j) => j !== i))}
              />
            </div>
            <Select
              value={block.choiceKey}
              ariaLabel={`Choice ${i + 1} question`}
              placeholder="Pick the choice question"
              options={choiceOptions}
              buttonClassName={formTrigger}
              onChange={(v) => update(i, { choiceKey: v })}
            />
            <MultiSelect
              values={block.followUpKeys}
              ariaLabel={`Choice ${i + 1} answers`}
              placeholder="Questions that go with it"
              options={followUpOptions.filter((o) => o.value !== block.choiceKey)}
              searchable
              buttonClassName={formTrigger}
              onChange={(keys) => update(i, { followUpKeys: byQuestionOrder(keys) })}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setBlocks((bs) => [...bs, { choiceKey: "", followUpKeys: [] }])}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add a choice
        </Button>
        {dirty && (
          <Button
            variant="primary"
            size="sm"
            disabled={!!problem || fetcher.state !== "idle"}
            onClick={() =>
              fetcher.submit(
                { intent: "set-ranked-choices", id: formId, blocks: JSON.stringify(blocks) },
                { method: "post" },
              )
            }
          >
            Save ranked choices
          </Button>
        )}
      </div>
      {(problem || error) && <span className="text-xs text-destructive">{problem ?? error}</span>}
    </div>
  );
}
