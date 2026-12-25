import type { Question } from "~/types";
import { AnswerValue } from "~/forms/components/AnswerValue";
import { fileAnswerName, isLayoutOnly, parseFileAnswer } from "~/forms/lib/form-answers";
import { visibleQuestions } from "~/forms/lib/form-logic";
import { Pill } from "~/components/ui/Pill";
import { parseSkillsRating } from "~/lib/skills-rating";

export function renderSkillsRating(value: string): React.ReactNode {
  return <AnswerValue value={value} kind="skills" />;
}

export interface AnswerDisplayProps {
  question: Question;
  answer: string;
  /**
   * When true, file answers are presigned download URLs and render as
   * clickable links. When false, the answer is a raw S3 key (e.g. on the apply
   * page's pre-submit review) and only the file name is shown.
   */
  presigned?: boolean;
  referenceLabels?: Record<string, string>;
}

const URL_TYPES: ReadonlyArray<Question["type"]> = ["github_url", "figma_url", "drive_url"];

export function AnswerDisplay({ question, answer, presigned = true, referenceLabels }: AnswerDisplayProps) {
  const skills = question.type === "skills_rating" ? Object.entries(parseSkillsRating(answer)) : [];
  if (skills.length > 0) {
    return (
      <ul className="flex flex-wrap gap-1.5 pt-1">
        {skills.map(([skill, rating]) => (
          <li key={skill}>
            <Pill>
              {skill} <span className="font-semibold tabular-nums">{rating}</span>
            </Pill>
          </li>
        ))}
      </ul>
    );
  }
  const files =
    question.type === "file"
      ? parseFileAnswer(answer).map((key) => ({
          name: fileAnswerName(key.split("?")[0]),
          key,
          href: presigned ? key : null,
        }))
      : undefined;
  const shownAnswer =
    question.type === "reference"
      ? (referenceLabels?.[answer] ??
        question.data.referenceOptions?.find((o) => o.value === answer)?.label ??
        answer ??
        "")
      : (answer ?? "");
  const kind = URL_TYPES.includes(question.type)
    ? "url"
    : question.type === "skills_rating"
      ? "skills"
      : undefined;
  return (
    <div className="text-sm text-foreground whitespace-pre-wrap">
      <AnswerValue value={files?.length ? "" : shownAnswer} files={files} kind={kind} />
    </div>
  );
}

export interface QuestionListProps {
  questions: Question[];
  answers: Record<string, string>;
  presigned?: boolean;
  referenceLabels?: Record<string, string>;
}

export function QuestionList({ questions: allQuestions, answers, presigned = true, referenceLabels }: QuestionListProps) {
  const questions = visibleQuestions(allQuestions, answers).filter((q) => !isLayoutOnly(q.type));
  if (questions.length === 0) {
    return <p className="text-sm text-muted-foreground">No questions in this section.</p>;
  }
  return (
    <div className="space-y-5">
      {questions.map(q => (
        <div key={q.key}>
          <p className="mb-1 text-xs text-muted-foreground">
            {q.data.label}
          </p>
          {answers[q.key]?.trim() ? (
            <AnswerDisplay question={q} answer={answers[q.key]} presigned={presigned} referenceLabels={referenceLabels} />
          ) : (
            <p className="text-sm text-muted-foreground">No answer</p>
          )}
        </div>
      ))}
    </div>
  );
}
