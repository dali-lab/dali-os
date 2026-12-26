import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { differenceInCalendarDays } from 'date-fns';
import { ChevronDown, FolderOpen } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useData } from '../../contexts/DataContext';
import { useMembers } from '../../contexts/useMembers';
import type { TaskStatus } from '../../types/project';
import { isClosed, STATUS_META } from '../../utils/taskStatus';
import { now } from '../../utils/time';
import { TopBar } from '../TopBar';
import { Eyebrow } from '../ui/Eyebrow';
import { Choice } from '../ui/Choice';
import { Refresh } from '../ui/Refresh';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { Text } from '../ui/Text';
import { FocusTaskCard } from './FocusTaskCard';
import { ProjectHeader } from './ProjectHeader';
import { TaskDetailSheet } from './TaskDetailSheet';
import { TaskRow } from './TaskRow';

const GROUP_ORDER: TaskStatus[] = ['InProgress', 'InReview', 'Todo', 'Backlog'];

interface ProjectTabProps {
  onStartTimer: (note?: string) => void;
  onOpenProfile: () => void;
}

export function ProjectTab({ onStartTimer, onOpenProfile }: ProjectTabProps) {
  const { colors, tw } = useTheme();
  const { projects, board, selectedProjectId, loadProjects, selectProject, changeTaskStatus } = useData();
  const { meId } = useMembers();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await loadProjects();
    setRefreshing(false);
  };

  const data = board.data;
  const projectList = projects.data ?? [];

  const body = () => {
    if (!data && (projects.loading || board.loading)) return <LoadingState />;
    if (!data && (projects.error || board.error)) return <ErrorState message={projects.error ?? board.error ?? ''} onRetry={() => void loadProjects()} />;
    if (!data) {
      return <EmptyState icon={FolderOpen} title="No active project" message="When you’re staffed on a project, it shows up here." />;
    }

    const { project, tasks, epics } = data;
    const myTasks = tasks.filter((t) => t.assigneeIds.includes(meId) && t.status !== 'Cancelled');
    const focus = GROUP_ORDER.map((s) => myTasks.find((t) => t.status === s)).find(Boolean);
    const doneTasks = myTasks.filter((t) => t.status === 'Done');
    const openTasks = myTasks.filter((t) => !isClosed(t.status) && t.id !== focus?.id);
    const inReviewCount = tasks.filter((t) => t.status === 'InReview').length;
    const daysLeft = project.sprint ? differenceInCalendarDays(new Date(project.sprint.endDate), now()) : null;

    return (
      <>
        <ProjectHeader
          project={project}
          inReviewCount={inReviewCount}
          daysLeft={daysLeft}
          onStartTimer={() => onStartTimer(focus?.title)}
        />

        <FocusTaskCard task={focus} epic={epics.find((e) => e.id === focus?.epicId)} onOpen={setSelectedId} onChangeStatus={changeTaskStatus} />

        <View style={tw`px-4 pt-6`}>
          <View style={tw`flex-row items-baseline justify-between`}>
            <Eyebrow>Your other tasks</Eyebrow>
            <Text style={tw`text-detail text-second`}>{openTasks.length} open</Text>
          </View>
          {openTasks.length === 0 ? (
            <EmptyState card message="Nothing else on your plate this sprint." style={tw`mt-2`} />
          ) : (
            <View style={tw`mt-2 overflow-hidden rounded-xl border border-line bg-card`}>
              {GROUP_ORDER.flatMap((s) => openTasks.filter((t) => t.status === s)).map((t, i) => (
                <TaskRow key={t.id} task={t} first={i === 0} onOpen={() => setSelectedId(t.id)} />
              ))}
            </View>
          )}

          {doneTasks.length > 0 ? (
            <View style={tw`mt-3`}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showDone }}
                onPress={() => setShowDone((v) => !v)}
                style={tw`flex-row items-center min-h-11 gap-1.5 self-start`}>
                <View style={[tw`h-2 w-2 rounded-full`, { backgroundColor: colors[STATUS_META.Done.color] }]} />
                <Text style={tw`font-semibold`}>{doneTasks.length} completed</Text>
                <View style={showDone ? { transform: [{ rotate: '180deg' }] } : undefined}>
                  <ChevronDown size={16} color={colors.text} />
                </View>
              </Pressable>
              {showDone ? (
                <View style={tw`mt-1 overflow-hidden rounded-xl border border-line bg-card`}>
                  {doneTasks.map((t, i) => (
                    <TaskRow key={t.id} task={t} first={i === 0} onOpen={() => setSelectedId(t.id)} />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </>
    );
  };

  return (
    <View style={tw`flex-1 bg-page`}>
      <TopBar title="Project" onOpenProfile={onOpenProfile} />
      <ScrollView
        contentContainerStyle={tw`pb-8`}
        refreshControl={<Refresh refreshing={refreshing} onRefresh={refresh} />}>
        {projectList.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={tw`gap-2 px-4 pt-4`}>
            {projectList.map((p) => {
              const active = p.id === selectedProjectId;
              return (
                <Choice
                  key={p.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  selected={active}
                  label={p.name}
                  onPress={() => void selectProject(p.id)}
                />
              );
            })}
          </ScrollView>
        ) : null}
        {body()}
      </ScrollView>
      <TaskDetailSheet
        task={data?.tasks.find((t) => t.id === selectedId)}
        epics={data?.epics ?? []}
        onClose={() => setSelectedId(null)}
        onChangeStatus={changeTaskStatus}
      />
    </View>
  );
}
