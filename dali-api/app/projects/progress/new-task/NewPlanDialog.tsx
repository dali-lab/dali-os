import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRevalidator } from "react-router";
import { MentionTextInput } from "~/components/MentionTextInput";
import { Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { useProgress } from "../context";
import { epicSpanOptions } from "../deadline";
import { usePlanDisplay, useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { epicOptions } from "../panels/parent";
import { SprintsField } from "../panels/SprintsField";
import { PROPERTY_CHIP } from "../PropertyChip";
import { flattenSprints } from "../sprints";
import { boardSideHref } from "../state";
import { createEpic, createStory, epicDatesBody, type PlanKind } from "../timeline/actions";
import { storyTargetEpic } from "../timeline/planning";
import { CreateDialog } from "./CreateDialog";
import { crumbName } from "./NewTaskDialog";

type Dates = { startsAt: string | null; endsAt: string | null };
const NO_DATES: Dates = { startsAt: null, endsAt: null };

export function NewPlanDialog() {
  const { state } = useNewTask();
  const { canEdit, boardKind, projectId } = useProgress();
  const navigate = useNavigate();
  const { open } = useSidePanel();
  const openHere = useRef<typeof open | null>(null);
  useEffect(() => {
    openHere.current = open;
    return () => {
      openHere.current = null;
    };
  }, [open]);
  const openCreated = (type: PlanKind, id: string) => {
    if (openHere.current) openHere.current(type, id);
    else navigate(boardSideHref(projectId, boardKind, { type, id }));
  };
  if (!state.open || state.kind === "task" || !canEdit) return null;
  return <NewPlanForm key={state.nonce} kind={state.kind} onOpenCreated={openCreated} />;
}

function NewPlanForm({ kind, onOpenCreated }: { kind: PlanKind; onOpenCreated: (kind: PlanKind, id: string) => void }) {
  const { state, close, open, openPlan } = useNewTask();
  const { data, options, tasks, boardKind, projectId } = useProgress();
  const { panel } = useSidePanel();
  const { setEpicCollapsed } = usePlanDisplay();
  const { revalidate } = useRevalidator();
  const toast = useToast();
  const isStory = kind === "story";
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);

  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [epicId, setEpicId] = useState(() => {
    if (state.seed.epicId) return state.seed.epicId;
    const live = options.epics.filter((e) => !e.archived);
    return (
      storyTargetEpic(
        panel,
        live.map((e) => ({ id: e.id, children: options.stories.filter((s) => s.epicId === e.id) })),
        tasks,
      ) ?? ""
    );
  });
  const [dates, setDates] = useState<Dates>(() => {
    if (isStory) return NO_DATES;
    const spans = epicSpanOptions(sprints, data.labMilestones, data.todayMs);
    const span = spans.find((o) => o.id === "next-two") ?? spans[0];
    return span ? epicDatesBody(span) : NO_DATES;
  });
  const epicTitle = options.epics.find((e) => e.id === epicId)?.title;

  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);

  async function create(addNext = false): Promise<boolean> {
    const name = title.trim();
    const body = text.trim();
    try {
      const id = isStory
        ? await createStory(epicId, name, { ...(body ? { notes: body } : {}), ...(dates.startsAt ? dates : {}) })
        : await createEpic(projectId, name, { ...(body ? { description: body } : {}), ...(sprints.length > 0 ? dates : {}) });
      if (isStory) setEpicCollapsed(epicId, false);
      const refreshed = revalidate();
      toast.success(isStory ? "Story created" : "Epic created", {
        actions: [{ label: "Open", onClick: () => onOpenCreated(kind, id) }],
      });
      if (addNext) {
        await refreshed;
        // The refreshed options arrive in a transition; opening in one too lets the next form find this item.
        startTransition(() => {
          if (!onScreen.current) return;
          if (isStory) open({ epicId, storyId: id });
          else openPlan("story", { epicId: id });
        });
      }
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not create the ${kind}.`);
      return false;
    }
  }

  return (
    <CreateDialog
      noun={kind}
      crumb={crumbName(boardKind, data.projectName)}
      title={title}
      onTitleChange={setTitle}
      dirty={title.trim() !== "" || text.trim() !== ""}
      ready={title.trim() !== "" && (!isStory || epicId !== "")}
      onCreate={() => create()}
      addNext={{ label: isStory ? "Create & add task" : "Create & add story", create: () => create(true) }}
      onCreateMore={() => {
        setTitle("");
        setText("");
      }}
      onClose={close}
      description={
        <MentionTextInput
          multiline
          autoGrow
          rows={1}
          variant="bare"
          ariaLabel={isStory ? "Description" : "Outcome"}
          placeholder={isStory ? "Description" : "What changes for people when this is done?"}
          value={text}
          onChange={setText}
          className="block text-base leading-[18px] text-foreground"
        />
      }
      chips={
        <>
          {isStory && (
            <Select
              ariaLabel="Epic"
              searchable
              searchPlaceholder="Search epics"
              value={epicId}
              options={epicOptions(options.epics)}
              buttonClassName={cn(PROPERTY_CHIP, "max-w-full")}
              bare
              trigger={
                epicTitle ? (
                  <>
                    <span aria-hidden className="h-[13px] w-[3px] shrink-0 rounded-full bg-[var(--os-epic-edge)]" />
                    <span className="truncate">{epicTitle}</span>
                  </>
                ) : (
                  <span className="font-normal text-os-muted">Pick an epic</span>
                )
              }
              onChange={setEpicId}
            />
          )}
          {sprints.length > 0 && (
            <SprintsField
              chip
              startsAt={dates.startsAt}
              endsAt={dates.endsAt}
              sprints={sprints}
              milestones={data.labMilestones}
              todayMs={data.todayMs}
              disabled={false}
              onChange={setDates}
              onClear={() => setDates(NO_DATES)}
            />
          )}
        </>
      }
    />
  );
}
