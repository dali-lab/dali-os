import React, { useRef } from 'react';
import { Pressable, View } from 'react-native';
import { Check, Link, RefreshCw } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useMembers } from '../../contexts/useMembers';
import type { Epic, Task, TaskStatus } from '../../types/project';
import { STATUS_META, TASK_STATUSES } from '../../utils/taskStatus';
import { formatShortDate } from '../../utils/time';
import { Avatar } from '../ui/Avatar';
import { BottomSheet } from '../ui/BottomSheet';
import { Eyebrow } from '../ui/Eyebrow';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

interface TaskDetailSheetProps {
  task?: Task;
  epics: Epic[];
  onClose: () => void;
  onChangeStatus: (id: string, status: TaskStatus) => void;
}

function Row({ label, children, alignTop }: { label: string; children: React.ReactNode; alignTop?: boolean }) {
  const { tw } = useTheme();
  return (
    <View style={[tw`flex-row justify-between gap-4`, alignTop ? tw`items-start` : tw`items-center`]}>
      <Text style={tw`text-second`}>{label}</Text>
      {children}
    </View>
  );
}

export function TaskDetailSheet({ task, epics, onClose, onChangeStatus }: TaskDetailSheetProps) {
  const { colors, tw } = useTheme();
  const { getMember } = useMembers();
  const lastTask = useRef<Task | undefined>(task);
  if (task) lastTask.current = task;
  const shown = task ?? lastTask.current;
  const epic = epics.find((e) => e.id === shown?.epicId);

  const dates =
    shown?.startDate && shown?.dueDate
      ? `${formatShortDate(shown.startDate)} – ${formatShortDate(shown.dueDate)}`
      : shown?.dueDate
        ? `Due ${formatShortDate(shown.dueDate)}`
        : 'No dates set';

  return (
    <BottomSheet open={Boolean(task)} onClose={onClose} title="Task">
      {shown ? (
        <>
          {epic ? <Eyebrow>{epic.name}</Eyebrow> : null}
          <Text style={tw`mt-1 text-heading font-bold`}>{shown.title}</Text>
          {shown.description ? <Text style={tw`mt-2 text-second`}>{shown.description}</Text> : null}

          <View style={tw`mt-5`}>
            <Eyebrow>Status</Eyebrow>
            <View accessibilityRole="radiogroup" style={tw`mt-2 overflow-hidden rounded-xl border border-line`}>
              {TASK_STATUSES.map((s, i) => {
                const selected = shown.status === s;
                return (
                  <Pressable
                    key={s}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => onChangeStatus(shown.id, s)}
                    style={({ pressed }) => [
                      tw`flex-row items-center min-h-11 gap-3 px-3 py-2.5`,
                      i > 0 && tw`border-t border-line`,
                      selected ? tw`bg-tint` : pressed ? tw`bg-grey` : null,
                    ]}>
                    <View style={[tw`h-2.5 w-2.5 rounded-full`, { backgroundColor: colors[STATUS_META[s].color] }]} />
                    <Text style={[tw`flex-1`, selected && tw`font-bold`]}>{STATUS_META[s].label}</Text>
                    {selected ? <Check size={18} color={colors.blue} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={tw`mt-5 gap-3`}>
            <Row label="Assignees" alignTop>
              <View style={tw`items-end gap-1.5`}>
                {shown.assigneeIds.length === 0 ? <Text style={tw`text-second`}>Unassigned</Text> : null}
                {shown.assigneeIds.map((id) => (
                  <View key={id} style={tw`flex-row items-center gap-2`}>
                    <Avatar name={getMember(id)?.name ?? '?'} size="xs" />
                    <Text>{getMember(id)?.name}</Text>
                  </View>
                ))}
              </View>
            </Row>
            <Row label="Dates">
              <Text style={tw`shrink`}>{dates}</Text>
            </Row>
            {shown.role ? (
              <Row label="Role">
                <Tag>{shown.role}</Tag>
              </Row>
            ) : null}
            <Row label="Activity">
              <Text>
                {shown.commentCount} comments · {shown.attachmentCount} files
              </Text>
            </Row>
            {shown.linkRef ? (
              <Row label="Linked">
                <View style={tw`flex-row items-center gap-1`}>
                  <Link size={16} color={colors.blue} />
                  <Text style={tw`text-blue`}>#{shown.linkRef}</Text>
                </View>
              </Row>
            ) : null}
          </View>

          <View style={tw`mt-5 flex-row items-center gap-2`}>
            <RefreshCw size={14} color={colors.second} />
            <Text style={tw`flex-1 text-detail text-second`}>Status changes sync to the DALI OS board</Text>
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}
