import { BookOpen, CircleSlash, Clock, Layers, ListTree, TriangleAlert, UserRound } from "lucide-react";
import { personOption } from "~/components/ui/PersonPicker";
import { FilterBar, choiceFilter, listFilter, type FilterBarColumn } from "~/components/FilterBar";
import { useProgress } from "./context";
import { useBoardFilters, useProgressView } from "./hooks";
import { NO_OFFERING, offeringPickerOptions } from "./offerings";
import { epicOptions } from "./panels/parent";
import { NO_STORY, filterFields } from "./state";

const DEPENDENCY_OPTIONS = [
  { value: "blocked", label: "Blocked", description: "Waiting on something that isn't done" },
  { value: "blocking", label: "Blocking", description: "Other open work waits on it" },
] as const;

export function useTaskFilterColumns(): FilterBarColumn[] {
  const { boardKind, options, data } = useProgress();
  const { filters, setFilters } = useBoardFilters();
  const fields = filterFields(boardKind);
  const epicFilters = useProgressView().unified;
  const columns: FilterBarColumn[] = [];

  if (fields.includes("owner"))
    columns.push(
      listFilter({
        key: "owner",
        label: "Owner",
        icon: UserRound,
        values: filters.owners,
        options: data.members.map(personOption),
        onChange: (owners) => setFilters({ owners }),
      }),
    );
  if (fields.includes("epic") && (epicFilters || filters.epic))
    columns.push(
      choiceFilter({
        key: "epic",
        label: "Epic",
        icon: Layers,
        value: filters.epic,
        options: epicOptions(options.epics, filters.epic),
        onChange: (epic) => setFilters({ epic }),
      }),
    );
  if (fields.includes("story"))
    columns.push(
      choiceFilter({
        key: "story",
        label: "Story",
        icon: ListTree,
        value: filters.story,
        options: [
          ...(epicFilters || filters.story === NO_STORY ? [{ value: NO_STORY, label: "No story" }] : []),
          ...options.stories
            .filter((s) => !s.archived || s.id === filters.story)
            .map((s) => ({ value: s.id, label: s.title, edge: "story" as const })),
        ],
        onChange: (story) => setFilters({ story }),
      }),
    );
  if (fields.includes("offering"))
    columns.push(
      choiceFilter({
        key: "offering",
        label: "Offering",
        icon: BookOpen,
        value: filters.offering,
        options: offeringPickerOptions(options.offerings, filters.offering).filter((o) => o.value !== NO_OFFERING),
        onChange: (offering) => setFilters({ offering }),
      }),
    );
  if (fields.includes("dependencies"))
    columns.push(
      choiceFilter({
        key: "dependencies",
        label: "Dependencies",
        icon: CircleSlash,
        value: filters.dependencies,
        options: DEPENDENCY_OPTIONS,
        onChange: (dependencies) => setFilters({ dependencies }),
      }),
    );
  if (fields.includes("overdue"))
    columns.push(
      choiceFilter({
        key: "overdue",
        label: "Due",
        icon: Clock,
        value: filters.overdue ? "overdue" : null,
        options: [{ value: "overdue", label: "Overdue" }],
        onChange: (next) => setFilters({ overdue: next !== null }),
      }),
    );
  if (data.attention && boardKind === "Standard")
    columns.push(
      choiceFilter({
        key: "attention",
        label: "Attention",
        icon: TriangleAlert,
        value: filters.attention ? "needs" : null,
        options: [{ value: "needs", label: "Needs attention" }],
        onChange: (next) => setFilters({ attention: next !== null }),
      }),
    );
  return columns;
}

export function TaskFilters() {
  const { boardKind } = useProgress();
  const { filters, setFilters, clear } = useBoardFilters();
  const columns = useTaskFilterColumns();
  return (
    <FilterBar
      columns={columns}
      onClearAll={clear}
      search={
        boardKind === "AlumniOutreach"
          ? { value: filters.query, onChange: (query) => setFilters({ query }), placeholder: "Search alumni" }
          : undefined
      }
    />
  );
}
