import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { cn } from "~/lib/cn";
import type { OutlineItem } from "~/docs/model";

export function DocsOutline({ items }: { items: OutlineItem[] }) {
  const { search } = useLocation();
  const [active, setActive] = useState(items[0]?.id ?? null);
  useEffect(() => {
    setActive(items[0]?.id ?? null);
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) seen.add(e.target.id);
          else seen.delete(e.target.id);
        }
        const first = items.find((i) => seen.has(i.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    for (const item of items) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  if (items.length === 0) return null;
  return (
    <nav aria-label="On this page" className="hidden w-44 shrink-0 flex-col gap-2 self-start pt-2 xl:flex">
      <div className="pb-0.5 text-xs font-semibold text-os-muted">On this page</div>
      {items.map((item) => (
        <Link
          key={item.id}
          to={{ search, hash: item.id }}
          aria-current={item.id === active ? "location" : undefined}
          className={cn(
            "text-sm leading-4",
            item.id === active ? "font-semibold text-os-accent-ink" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {item.text}
        </Link>
      ))}
    </nav>
  );
}
