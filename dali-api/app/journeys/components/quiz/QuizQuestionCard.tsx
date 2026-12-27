import { useId } from "react";
import { Check, X } from "lucide-react";
import type { QuizQuestion } from "~/journeys/lib/types";
import { isOpenResponse } from "~/journeys/lib/quiz";
import { cn } from "~/lib/cn";
import { Radio } from "~/components/ui/Radio";
import { TextArea } from "~/components/ui/TextArea";

export function QuizQuestionCard({
  question,
  index,
  answer,
  graded,
  reveal,
  onChange,
}: {
  question: QuizQuestion;
  index: number;
  answer: string;
  /** null until the quiz is checked. */
  graded: boolean | null;
  /** Show answers and explanations (once the quiz is passed). */
  reveal: boolean;
  onChange: (value: string) => void;
}) {
  const promptId = useId();
  const locked = graded !== null;
  const open = isOpenResponse(question);

  return (
    <li>
      <p id={promptId} className="flex gap-3 text-base font-medium leading-7 text-foreground">
        <span className="tabular-nums text-os-muted">{index + 1}.</span>
        <span>{question.prompt}</span>
      </p>

      <div className="mt-4 pl-7">
        {question.type === "multiple-choice" ? (
          <div role="radiogroup" aria-labelledby={promptId} className="space-y-2">
            {question.options.map((opt) => {
              const selected = answer === opt.id;
              const showCorrect = locked && opt.id === question.correctOptionId && (graded || reveal);
              const showWrong = locked && selected && !graded;
              return (
                <Radio
                  key={opt.id}
                  name={`q-${question.id}`}
                  value={opt.id}
                  checked={selected}
                  disabled={locked}
                  onChange={() => onChange(opt.id)}
                  className={cn(
                    "rounded-os-item border px-4 py-3 text-sm transition-colors",
                    showCorrect
                      ? "border-os-green bg-os-green/10 text-foreground"
                      : showWrong
                        ? "border-destructive bg-destructive/10 text-foreground"
                        : selected
                          ? "border-os-accent-ink/60 bg-muted text-foreground"
                          : "border-border text-foreground/85",
                    locked ? "cursor-default" : "cursor-pointer hover:border-os-container-hi",
                  )}
                >
                  <span className="flex-1">{opt.text}</span>
                  {showCorrect && <Check className="size-icon shrink-0 text-os-green" aria-label="Correct answer" />}
                  {showWrong && <X className="size-icon shrink-0 text-destructive" aria-label="Your answer, incorrect" />}
                </Radio>
              );
            })}
          </div>
        ) : (
          <div className="os-form">
            <TextArea
              aria-labelledby={promptId}
              rows={3}
              value={answer}
              disabled={locked}
              placeholder={open ? "Write your response" : "Type your answer"}
              onChange={(e) => onChange(e.target.value)}
              invalid={locked && !graded}
              className={cn("leading-6", locked && graded && "border-os-green")}
            />
          </div>
        )}

        {locked && (
          <div className="mt-3 text-sm" aria-live="polite">
            <p className={cn("flex items-center gap-1.5 font-medium", graded ? "text-os-green" : "text-destructive")}>
              {graded ? <Check className="size-icon" aria-hidden /> : <X className="size-icon" aria-hidden />}
              {graded ? (open ? "Response recorded" : "Correct") : "Not quite"}
            </p>
            {!graded && reveal && question.type === "short-answer" && (
              <p className="mt-1 text-muted-foreground">
                Accepted answer: <span className="text-foreground">{question.acceptedAnswers.find((a) => a.trim())}</span>
              </p>
            )}
            {(graded || reveal) && question.explanation && (
              <p className="mt-1 leading-6 text-muted-foreground">{question.explanation}</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
