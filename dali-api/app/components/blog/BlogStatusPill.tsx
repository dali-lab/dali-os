import type { BlogStatus } from "~/blog/lib/blog-post.server";
import { Pill } from "~/components/ui/Pill";

const STATUS = {
  published: { dot: "done", label: "Published" },
  review: { dot: "waiting", label: "In review" },
  draft: { dot: "unset", label: "Draft" },
} as const;

export function BlogStatusPill({ status }: { status: BlogStatus }) {
  return <Pill dot={STATUS[status].dot}>{STATUS[status].label}</Pill>;
}
