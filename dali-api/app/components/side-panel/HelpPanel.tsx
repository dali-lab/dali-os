import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Loader2 } from "lucide-react";
import { DocsArticle } from "~/components/docs/DocsArticle";
import { PanelFrame } from "~/components/side-panel/PanelFrame";
import { useSidePanel } from "~/components/side-panel/use-side-panel";
import { usePageHelp } from "~/components/help/use-page-help";
import type { SidePanel } from "~/lib/side-panel";
import type { HelpPanelArticle } from "~/routes/api.help.articles.$slug";

const NO_SLUGS: ReadonlySet<string> = new Set();

type Load = { slug: string; article: HelpPanelArticle | null };

export default function HelpPanel({ panel, onClose }: { panel: SidePanel; onClose: () => void }) {
  const [load, setLoad] = useState<Load | null>(null);
  const { pathname } = useLocation();
  const { open } = useSidePanel();
  const others = usePageHelp(pathname).filter((a) => a.slug !== panel.id);

  useEffect(() => {
    let live = true;
    fetch(`/api/help/articles/${encodeURIComponent(panel.id)}`, { credentials: "include" })
      .then((res) => (res.ok ? (res.json() as Promise<HelpPanelArticle>) : null))
      .catch(() => null)
      .then((article) => {
        if (live) setLoad({ slug: panel.id, article });
      });
    return () => {
      live = false;
    };
  }, [panel.id]);

  const current = load?.slug === panel.id ? load : null;
  const article = current?.article ?? null;

  return (
    <PanelFrame
      panel={panel}
      title="Help"
      onClose={onClose}
      footer={
        others.length > 0 && (
          <nav aria-label="More about this page" className="-mx-4 border-t border-border bg-card px-7 py-4">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-os-muted">More about this page</p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
              {others.map((a) => (
                <button
                  key={a.slug}
                  type="button"
                  onClick={() => open({ type: "help", id: a.slug })}
                  className="text-sm text-os-accent-ink hover:underline"
                >
                  {a.title}
                </button>
              ))}
            </div>
          </nav>
        )
      }
    >
      {!current ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-os-accent-ink motion-reduce:animate-none" />
        </div>
      ) : article ? (
        <div className="px-3 pt-4">
          <DocsArticle compact title={article.title} description={article.summary} body={article.body} slugs={NO_SLUGS} numberedSteps />
        </div>
      ) : (
        <p className="px-3 py-12 text-center text-sm text-muted-foreground">This article isn't available.</p>
      )}
    </PanelFrame>
  );
}
