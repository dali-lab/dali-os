import { Children, isValidElement, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { Link } from "react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { headingId, isChangeLabel, plainHeadingText, rewriteDocLink } from "~/docs/model";
import { CodeBlock } from "./CodeBlock";
import { buttonClasses } from "~/components/ui/Button";
import { remarkDocsCallout, remarkDropHtmlComments } from "./callout";

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

const headingProps = (children: ReactNode) => ({ id: headingId(plainHeadingText(textOf(children))) });

function Anchored({ id, children }: { id: string; children: ReactNode }) {
  return (
    <a href={`#${id}`} className="text-inherit no-underline hover:underline">
      {children}
    </a>
  );
}

function codeOf(children: ReactNode): { code: string; language: string | null } {
  const child = Children.toArray(children).find(isValidElement) as
    | { props: { className?: string; children?: ReactNode } }
    | undefined;
  const language = /language-(\S+)/.exec(child?.props.className ?? "")?.[1] ?? null;
  return { code: textOf(child?.props.children ?? children).replace(/\n$/, ""), language };
}

export function DocsArticle({
  title,
  description,
  body,
  slugs,
  numberedSteps = false,
  action,
  compact = false,
}: {
  title: string;
  description: string;
  body: string;
  slugs: ReadonlySet<string>;
  numberedSteps?: boolean;
  action?: { label: string; to: string } | null;
  compact?: boolean;
}) {
  return (
    <article className="min-w-0 max-w-[760px] flex-1">
      <h1 className={`font-heading font-medium tracking-tight text-os-fg ${compact ? "text-[28px]" : "text-4xl"}`}>{title}</h1>
      {description ? <p className="mt-3 text-[15px] leading-[22px] text-os-grey">{description}</p> : null}
      <div className="mt-5 text-[15px] leading-[25px] text-os-fg [word-break:break-word]">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkDocsCallout, remarkDropHtmlComments]}
          components={{
            h2: ({ children }) => {
              const { id } = headingProps(children);
              return (
                <h2 id={id} className="mt-9 mb-3 scroll-mt-6 font-heading text-xl font-semibold text-os-fg">
                  <Anchored id={id}>{children}</Anchored>
                </h2>
              );
            },
            h3: ({ children }) => {
              const label = plainHeadingText(textOf(children));
              if (isChangeLabel(label)) {
                return (
                  <h3
                    className={`mt-5 mb-2 text-xs font-bold uppercase tracking-[0.08em] ${label === "Added" ? "text-os-green" : "text-os-grey"}`}
                  >
                    {children}
                  </h3>
                );
              }
              const { id } = headingProps(children);
              return (
                <h3 id={id} className="mt-6 mb-2 scroll-mt-6 font-heading text-base font-semibold text-os-fg">
                  <Anchored id={id}>{children}</Anchored>
                </h3>
              );
            },
            p: (props) => <p className="my-3" {...props} />,
            a: ({ href, children }) => {
              const target = rewriteDocLink(href, slugs);
              return target?.startsWith("/") ? (
                <Link to={target} className="text-os-accent hover:underline">
                  {children}
                </Link>
              ) : (
                <a href={target} target="_blank" rel="noreferrer" className="text-os-accent hover:underline">
                  {children}
                </a>
              );
            },
            ul: (props) => <ul className="my-3 flex list-disc flex-col gap-1.5 pl-5" {...props} />,
            ol: ({ children, node: _node, ...props }) =>
              numberedSteps ? (
                <ol className="my-3 flex flex-col gap-2.5">
                  {Children.toArray(children)
                    .filter(isValidElement)
                    .map((li, i) => (
                      <li key={i} className="flex gap-3">
                        <span
                          aria-hidden
                          className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full bg-os-well text-xs font-bold text-os-grey"
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 [&>p]:my-0">{(li as { props: { children?: ReactNode } }).props.children}</div>
                      </li>
                    ))}
                </ol>
              ) : (
                <ol className="my-3 flex list-decimal flex-col gap-1.5 pl-5" {...props}>
                  {children}
                </ol>
              ),
            li: (props) => <li className="marker:text-os-muted" {...props} />,
            strong: (props) => <strong className="font-bold" {...props} />,
            hr: (props) => <hr className="my-6 border-os-container" {...props} />,
            code: (props) => <code className="font-mono text-[13px] text-os-fg" {...props} />,
            pre: ({ children }) => {
              const { code, language } = codeOf(children);
              return <CodeBlock code={code} language={language} />;
            },
            blockquote: ({ children, ...props }) =>
              (props as Record<string, unknown>)["data-callout"] ? (
                <div
                  role="note"
                  className="my-4 flex gap-3 rounded-xl border border-os-container bg-os-card px-3.5 py-3 text-sm leading-[22px] text-os-fg"
                >
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-os-amber" />
                  <div className="min-w-0 [&>p]:my-0">{children}</div>
                </div>
              ) : (
                <blockquote className="my-4 border-l-2 border-os-container pl-3 text-os-grey">{children}</blockquote>
              ),
            table: (props) => (
              <div className="my-4 overflow-x-auto rounded-xl border border-os-container">
                <table className="w-full border-collapse text-left text-sm [word-break:normal]" {...props} />
              </div>
            ),
            thead: (props) => <thead className="bg-os-card" {...props} />,
            th: (props) => (
              <th
                className="whitespace-nowrap px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted"
                {...props}
              />
            ),
            td: (props) => <td className="border-t border-os-container px-3.5 py-2.5 align-top [&_code]:whitespace-nowrap" {...props} />,
          }}
        >
          {body}
        </ReactMarkdown>
      </div>
      {action ? (
        <div className="mt-8 border-t border-os-container pt-[18px]">
          <Link to={action.to} className={buttonClasses("secondary", "sm")}>
            <ExternalLink size={14} aria-hidden />
            {action.label}
          </Link>
        </div>
      ) : null}
    </article>
  );
}
