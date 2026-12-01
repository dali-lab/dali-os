import { useProgress } from "../context";
import type { StoryPanelProps } from "./props";

export function StoryPanel({ id }: StoryPanelProps) {
  const { options } = useProgress();
  const story = options.stories.find((s) => s.id === id);
  return <p className="text-sm text-muted-foreground">{story ? story.title : "This story is not on this board."}</p>;
}
