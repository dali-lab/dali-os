export type DrawerField = {
  key: string;
  label: string;
  value: string;
  files?: { name: string; key: string }[];
  note?: string;
};

export function ResponseAnswers({ fields }: { fields: DrawerField[] }) {
  return (
    <dl className="flex flex-col gap-4">
      {fields.map((f) => (
        <div key={f.key}>
          <dt className="mb-0.5 text-xs font-medium text-muted-foreground">
            {f.label}
            {f.note && <span className="ml-1.5 font-normal text-os-grey">{f.note}</span>}
          </dt>
          <dd className="whitespace-pre-wrap text-sm text-foreground">
            {f.files?.length ? (
              <span className="flex flex-col gap-1">
                {f.files.map((file) => (
                  <a
                    key={file.key}
                    href={`/api/upload/raw?key=${encodeURIComponent(file.key)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-os-accent hover:underline"
                  >
                    {file.name}
                  </a>
                ))}
              </span>
            ) : (
              f.value || "—"
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
