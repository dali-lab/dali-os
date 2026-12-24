import React from 'react';
import { View } from 'react-native';
import { Calendar, MessageSquare, Paperclip, PartyPopper } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useMembers } from '../../contexts/useMembers';
import type { Epic, Task, TaskStatus } from '../../types/project';
import { STATUS_META, nextStep } from '../../utils/taskStatus';
import { formatShortDate } from '../../utils/time';
import { AvatarStack } from '../ui/AvatarStack';
import { Button } from '../ui/Button';
import { Eyebrow } from '../ui/Eyebrow';
import { EmptyState } from '../ui/StateViews';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

interface FocusTaskCardProps {
  task?: Task;
  epic?: Epic;
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, status: TaskStatus) => void;
}

function Meta({ icon: I, children }: { icon: typeof Calendar; children: React.ReactNode }) {
  const { colors, tw } = useTheme();
  return (
    <View style={tw`flex-row items-center gap-1`}>
      <I size={14} color={colors.second} />
      <Text style={tw`text-detail text-second`}>{children}</Text>
    </View>
  );
}

export function FocusTaskCard({ task, epic, onOpen, onChangeStatus }: FocusTaskCardProps) {
  const { colors, tw } = useTheme();
  const { getMember } = useMembers();
  const step = task ? nextStep(task.status) : null;

  return (
    <View style={tw`px-4 pt-6`}>
      <Eyebrow>Your immediate task</Eyebrow>
      {!task ? (
        <EmptyState card icon={PartyPopper} title="You’re all caught up" message="Pick something up from the backlog in DALI OS." style={tw`mt-2`} />
      ) : (
        <View style={tw`mt-2 rounded-xl border border-line bg-card p-4`}>
          <View style={tw`flex-row items-center gap-2`}>
            <Tag status={STATUS_META[task.status].color}>{STATUS_META[task.status].label}</Tag>
            {epic ? (
              <Text numberOfLines={1} style={tw`flex-1 text-detail text-second`}>
                {epic.name}
              </Text>
            ) : null}
          </View>
          <Text style={tw`mt-2 text-heading font-bold`}>{task.title}</Text>
          {task.description ? (
            <Text numberOfLines={2} style={tw`mt-1 text-second`}>
              {task.description}
            </Text>
          ) : null}

          <View style={[tw`mt-3 flex-row flex-wrap items-center`, { columnGap: 12, rowGap: 6 }]}>
            {task.dueDate ? <Meta icon={Calendar}>Due {formatShortDate(task.dueDate)}</Meta> : null}
            {task.attachmentCount > 0 ? <Meta icon={Paperclip}>{task.attachmentCount}</Meta> : null}
            {task.commentCount > 0 ? <Meta icon={MessageSquare}>{task.commentCount}</Meta> : null}
            {task.role ? <Tag>{task.role}</Tag> : null}
          </View>

          <View style={tw`mt-3 flex-row items-center gap-2`}>
            <AvatarStack names={task.assigneeIds.map((id) => getMember(id)?.name ?? '?')} overlap={6} />
            <Text numberOfLines={1} style={tw`flex-1 text-detail text-second`}>
              {task.assigneeIds.map((id) => getMember(id)?.name.split(' ')[0]).join(', ')}
            </Text>
          </View>

          <View style={tw`mt-4 flex-row gap-2`}>
            {step ? (
              <View style={tw`flex-1`}>
                <Button fullWidth onPress={() => onChangeStatus(task.id, step.status)}>
                  {step.label}
                </Button>
              </View>
            ) : null}
            <View style={tw`flex-1`}>
              <Button fullWidth variant="grey" onPress={() => onOpen(task.id)}>
                Details
              </Button>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
