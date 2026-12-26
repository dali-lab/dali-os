import React from 'react';
import { Pressable, View } from 'react-native';
import { Calendar, Pencil, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../theme';
import type { Role, TimeEntry } from '../../api/contract';
import { formatHours, fromDateKey } from '../../utils/hours';
import { roleColor } from '../../utils/roleColor';
import { formatDayLabel, formatTimeRange } from '../../utils/time';
import { SwipeRow } from '../ui/SwipeRow';
import { EmptyState } from '../ui/StateViews';
import { Text } from '../ui/Text';

export function entryTitle(entry: TimeEntry, role: Role | undefined): string {
  return entry.meetingTitle ?? entry.note ?? `${role?.label ?? 'Work'} time`;
}

interface EntryListProps {
  entries: TimeEntry[];
  roles: Role[];
  onOpen: (entry: TimeEntry) => void;
  onDelete: (entry: TimeEntry) => void;
}

export function EntryList({ entries, roles, onOpen, onDelete }: EntryListProps) {
  const { colors, tw } = useTheme();
  const roleIds = roles.map((r) => r.roleRefId);
  const days = Array.from(new Set(entries.map((e) => e.day))).sort((a, b) => b.localeCompare(a));

  if (entries.length === 0) {
    return <EmptyState card message="No time logged this period yet. Clock in to get started." style={tw`mt-2`} />;
  }

  return (
    <View style={tw`mt-2 gap-4`}>
      {days.map((day) => {
        const dayEntries = entries
          .filter((e) => e.day === day)
          .sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? ''));
        const dayTotal = dayEntries.reduce((s, e) => s + e.hours, 0);
        return (
          <View key={day}>
            <View style={tw`flex-row items-baseline justify-between px-1`}>
              <Text accessibilityRole="header" style={tw`text-detail font-semibold`}>
                {formatDayLabel(fromDateKey(day))}
              </Text>
              <Text style={tw`text-detail text-second`}>{formatHours(dayTotal)}</Text>
            </View>
            <View style={tw`mt-1.5 overflow-hidden rounded-xl border border-line bg-card`}>
              {dayEntries.map((e, i) => {
                const role = roles.find((r) => r.roleRefId === e.roleRefId);
                const SourceIcon = e.source === 'Meeting' ? Calendar : Pencil;
                const range = e.startTime && e.endTime ? formatTimeRange(e.startTime, e.endTime) : null;
                return (
                  <View key={e.id} style={i > 0 && tw`border-t border-line`}>
                  <SwipeRow
                    actions={[
                      { label: 'Edit', icon: Pencil, onPress: () => onOpen(e) },
                      { label: e.source === 'Meeting' ? 'Remove' : 'Delete', icon: Trash2, danger: true, onPress: () => onDelete(e) },
                    ]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint={e.source === 'Meeting' ? 'From a meeting' : 'Added by you'}
                    onPress={() => onOpen(e)}
                    style={({ pressed }) => [tw`flex-row items-center min-h-14 gap-3 px-4 py-2.5`, pressed && tw`bg-grey`]}>
                    <View style={[tw`h-8 w-1 rounded-full`, { backgroundColor: roleColor(colors, roleIds, e.roleRefId) }]} />
                    <View style={tw`flex-1`}>
                      <Text numberOfLines={1} style={tw`font-semibold`}>
                        {entryTitle(e, role)}
                      </Text>
                      <View style={tw`flex-row items-center gap-1`}>
                        <SourceIcon size={14} color={colors.second} />
                        <Text numberOfLines={1} style={tw`flex-1 text-detail text-second`}>
                          {[range, role?.label ?? (e.roleRefId ? null : 'No role yet')].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </View>
                    <Text style={[tw`font-semibold`, { fontVariant: ['tabular-nums'] }]}>{formatHours(e.hours)}</Text>
                  </Pressable>
                  </SwipeRow>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}
