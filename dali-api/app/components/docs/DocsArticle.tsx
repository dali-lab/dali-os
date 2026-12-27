import { SCROLL_BELOW_BARS } from "~/components/SectionNav";
import { PAGE_TITLE_CLASS } from "~/components/PageTitle";
import { Children, isValidElement, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { Link, useLocation } from "react-router";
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
  const { search } = useLocation();
  return (
    <Link to={{ search, hash: id }} className="text-inherit no-underline hover:underline">
      {children}
    </Link>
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
      <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
      {description ? <p className="mt-3 text-base leading-[22px] text-muted-foreground">{description}</p> : null}
      <div className="mt-5 text-base leading-[25px] text-foreground [word-break:break-word]">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkDocsCallout, remarkDropHtmlComments]}
          components={{
            h2: ({ children }) => {
              const { id } = headingProps(children);
              return (
                <h2 id={id} className={`mt-9 mb-3 ${SCROLL_BELOW_BARS} text-lg font-semibold text-foreground`}>
                  <Anchored id={id}>{children}</Anchored>
                </h2>
              );
            },
            h3: ({ children }) => {
              const label = plainHeadingText(textOf(children));
              if (isChangeLabel(label)) {
                return (
                  <h3
                    className={`mt-5 mb-2 text-sm font-semibold ${label === "Added" ? "text-os-green" : "text-muted-foreground"}`}
                  >
                    {children}
                  </h3>
                );
              }
              const { id } = headingProps(children);
              return (
                <h3 id={id} className={`mt-6 mb-2 ${SCROLL_BELOW_BARS} text-base font-semibold text-foreground`}>
                  <Anchored id={id}>{children}</Anchored>
                </h3>
              );
            },
            p: (props) => <p className="my-3" {...props} />,
            a: ({ href, children }) => {
              const target = rewriteDocLink(href, slugs);
              return target?.startsWith("/") ? (
                <Link to={target} className="text-os-accent-ink hover:underline">
                  {children}
                </Link>
              ) : (
                <a href={target} target="_blank" rel="noreferrer" className="text-os-accent-ink hover:underline">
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
                          className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full bg-os-well text-xs font-bold text-muted-foreground"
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
            hr: (props) => <hr className="my-6 border-border" {...props} />,
            code: (props) => <code className="font-mono text-sm text-foreground" {...props} />,
            pre: ({ children }) => {
              const { code, language } = codeOf(children);
              return <CodeBlock code={code} language={language} />;
            },
            blockquote: ({ children, ...props }) =>
              (props as Record<string, unknown>)["data-callout"] ? (
                <div
                  role="note"
                  className="my-4 flex gap-3 rounded-xl border border-border bg-card px-3.5 py-3 text-sm leading-[22px] text-foreground"
                >
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-os-amber" />
                  <div className="min-w-0 [&>p]:my-0">{children}</div>
                </div>
              ) : (
                <blockquote className="my-4 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
              ),
            table: (props) => (
              <div className="my-4 overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full border-collapse text-left text-sm [word-break:normal]" {...props} />
              </div>
            ),
            th: (props) => (
              <th
                className="whitespace-nowrap px-3.5 py-2 text-xs font-semibold text-os-muted"
                {...props}
              />
            ),
            td: (props) => <td className="border-t border-border px-3.5 py-2.5 align-top [&_code]:whitespace-nowrap" {...props} />,
          }}
        >
          {body}
        </ReactMarkdown>
      </div>
      {action ? (
        <div className="mt-8 border-t border-border pt-[18px]">
          <Link to={action.to} className={buttonClasses("secondary")}>
            <ExternalLink className="size-icon-sm" aria-hidden />
            {action.label}
          </Link>
        </div>
      ) : null}
    </article>
  );
}
