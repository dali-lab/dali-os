import { cn } from "~/lib/cn";
import { certificateFieldValue, isBoxField, LINE_HEIGHT, type PlacedField } from "~/education/lib/certificate-fields";

/** The background with its values on top, sized in cqw so the text scales with the image at any width. */
export function CertificateTemplateView({
  template,
  values,
  sizes,
  alt = "Certificate",
  className,
}: {
  template: { bgUrl: string; bgWidth: number; bgHeight: number; fields: PlacedField[] };
  values: Parameters<typeof certificateFieldValue>[1];
  sizes: number[];
  alt?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("relative w-full overflow-hidden [container-type:inline-size]", className ?? "rounded-lg shadow-brand-2 print:shadow-none")}
      style={{ aspectRatio: `${template.bgWidth} / ${template.bgHeight}` }}
    >
      <img
        src={template.bgUrl}
        alt={alt}
        className="absolute inset-0 h-full w-full object-contain"
      />
      {template.fields.map((f, i) => {
        const text = certificateFieldValue(f.key, values);
        if (!text) return null;
        const size = sizes[i] ?? f.fontSize;
        const common = {
          fontSize: `${(size / template.bgWidth) * 100}cqw`,
          color: f.color,
          fontWeight: f.bold ? 700 : 400,
          fontFamily: "Helvetica, Arial, sans-serif",
        };
        if (isBoxField(f)) {
          return (
            <span
              key={`${f.key}-${i}`}
              data-field={f.key}
              className="absolute overflow-hidden break-words"
              style={{
                ...common,
                left: `${f.x * 100}%`,
                top: `${f.y * 100}%`,
                width: `${f.w * 100}%`,
                textAlign: f.align,
                lineHeight: LINE_HEIGHT,
              }}
            >
              {text}
            </span>
          );
        }
        return (
          <span
            key={`${f.key}-${i}`}
            data-field={f.key}
            className="absolute whitespace-nowrap leading-none"
            style={{
              ...common,
              left: `${f.x * 100}%`,
              top: `${f.y * 100}%`,
              transform:
                f.align === "center"
                  ? "translateX(-50%)"
                  : f.align === "right"
                    ? "translateX(-100%)"
                    : undefined,
            }}
          >
            {text}
          </span>
        );
      })}
    </div>
  );
}
