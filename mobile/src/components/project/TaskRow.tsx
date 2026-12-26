import React from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme';
import type { Task } from '../../types/project';
import { isClosed, STATUS_META } from '../../utils/taskStatus';
import { formatShortDate } from '../../utils/time';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

export function TaskRow({ task, onOpen, first }: { task: Task; onOpen: () => void; first?: boolean }) {
  const { tw } = useTheme();
  const meta = STATUS_META[task.status];
  const details = [task.dueDate && `Due ${formatShortDate(task.dueDate)}`, task.role].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [tw`min-h-14 flex-row items-center gap-3 px-4 py-3`, !first && tw`border-t border-line`, pressed && tw`bg-grey`]}>
      <View style={tw`flex-1`}>
        <Text numberOfLines={1} style={isClosed(task.status) ? tw`text-second line-through` : tw`font-semibold`}>
          {task.title}
        </Text>
        {details ? (
          <Text numberOfLines={1} style={tw`text-detail text-second`}>
            {details}
          </Text>
        ) : null}
      </View>
      <Tag status={meta.color}>{meta.label}</Tag>
    </Pressable>
  );
}
