import { AnswerValue, type AnswerFileLink } from "~/forms/components/AnswerValue";

export type DrawerField = {
  key: string;
  label: string;
  value: string;
  files?: AnswerFileLink[];
  kind?: "url" | "skills";
  note?: string;
};

export function ResponseAnswers({ fields }: { fields: DrawerField[] }) {
  return (
    <dl className="flex flex-col gap-4">
      {fields.map((f) => (
        <div key={f.key}>
          <dt className="mb-0.5 text-xs font-medium text-muted-foreground">
            {f.label}
            {f.note && <span className="ml-1.5 font-normal text-muted-foreground">{f.note}</span>}
          </dt>
          <dd className="whitespace-pre-wrap text-sm text-foreground">
            <AnswerValue value={f.value} files={f.files} kind={f.kind} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
