export type TimelineTaskStatus = "Todo" | "InProgress" | "Blocked" | "Done" | "Cancelled";

export type TimelineTask = {
  id: string;
  title: string;
  status: TimelineTaskStatus;
  startsAt: string;
  endsAt: string;
  assignees: { id: string; name: string }[];
  commentCount: number;
  fileCount: number;
};

export type TimelineStory = {
  id: string;
  title: string;
  description?: string | null;
  incomplete?: boolean;
  dependsOn?: string[];
  startsAt: string | null;
  endsAt: string | null;
  tasks: TimelineTask[];
};

export type TimelineEpic = {
  id: string;
  title: string;
  description?: string | null;
  dependsOn?: string[];
  startsAt: string | null;
  endsAt: string | null;
  stories: TimelineStory[];
  tasks: TimelineTask[];
};

export type TimelineTerm = { code: string; startsAt: string; endsAt: string };
