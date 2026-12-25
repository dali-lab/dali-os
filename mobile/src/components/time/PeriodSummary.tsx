import React from 'react';
import { View } from 'react-native';
import { addDays, differenceInCalendarDays, format, startOfWeek } from 'date-fns';
import { ExternalLink } from 'lucide-react-native';
import { useTheme } from '../../theme';
import type { Role, TimeEntry } from '../../api/contract';
import { formatHours, fromDateKey, toDateKey } from '../../utils/hours';
import { roleColor } from '../../utils/roleColor';
import { Eyebrow } from '../ui/Eyebrow';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

const CHART_HEIGHT = 56;

interface PeriodSummaryProps {
  period: { start: string; end: string };
  today: string;
  roles: Role[];
  entries: TimeEntry[];
  runningHours: number;
  runningRoleId?: string;
}

export function PeriodSummary({ period, today, roles, entries, runningHours, runningRoleId }: PeriodSummaryProps) {
  const { colors, tw } = useTheme();
  const roleIds = roles.map((r) => r.roleRefId);
  const total = entries.reduce((s, e) => s + e.hours, 0) + runningHours;
  const hoursFor = (roleRefId: string | null) =>
    entries.filter((e) => e.roleRefId === roleRefId).reduce((s, e) => s + e.hours, 0) + (runningRoleId === roleRefId ? runningHours : 0);
  const byRole = [
    ...roles.map((r) => ({ id: r.roleRefId, label: r.label, hours: hoursFor(r.roleRefId) })),
    { id: null, label: 'Other roles', hours: entries.filter((e) => !roleIds.includes(e.roleRefId ?? '')).reduce((s, e) => s + e.hours, 0) },
  ].filter((r) => r.hours > 0);

  const todayDate = fromDateKey(today);
  const end = fromDateKey(period.end);
  const daysLeft = differenceInCalendarDays(end, todayDate);
  const weekStart = startOfWeek(todayDate);
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(weekStart, i);
    const key = toDateKey(day);
    const isToday = key === today;
    const hours = entries.filter((e) => e.day === key).reduce((s, e) => s + e.hours, 0) + (isToday ? runningHours : 0);
    return { day, key, hours, isToday };
  });
  const weekTotal = week.reduce((s, d) => s + d.hours, 0);
  const max = Math.max(4, ...week.map((d) => d.hours));

  return (
    <View style={tw`px-4 pt-4`}>
      <View style={tw`rounded-xl border border-line bg-card p-4`}>
        <View style={tw`flex-row flex-wrap items-start justify-between gap-x-3 gap-y-2`}>
          <View>
            <Eyebrow>Pay period</Eyebrow>
            <Text style={tw`mt-0.5`}>
              {format(fromDateKey(period.start), 'MMM d')} – {format(end, 'MMM d')}
            </Text>
          </View>
          <Tag status={daysLeft <= 2 ? 'waiting' : undefined}>{daysLeft <= 0 ? 'Closes today' : `Closes in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}</Tag>
        </View>

        <Text style={[tw`mt-3 text-title font-bold`, { fontVariant: ['tabular-nums'] }]}>{formatHours(total)}</Text>
        <Text style={tw`text-detail text-second`}>logged this period</Text>

        {byRole.length > 0 ? (
          <>
            <View style={tw`mt-3 h-2.5 flex-row overflow-hidden rounded-full bg-well`}>
              {byRole.map((r) => (
                <View key={r.id ?? 'other'} style={{ width: `${(r.hours / total) * 100}%`, backgroundColor: roleColor(colors, roleIds, r.id) }} />
              ))}
            </View>
            <View style={tw`mt-2.5 gap-1`}>
              {byRole.map((r) => (
                <View key={r.id ?? 'other'} style={tw`flex-row items-center gap-2`}>
                  <View style={[tw`h-2 w-2 rounded-full`, { backgroundColor: roleColor(colors, roleIds, r.id) }]} />
                  <Text numberOfLines={1} style={tw`flex-1`}>
                    {r.label}
                  </Text>
                  <Text style={[tw`font-semibold`, { fontVariant: ['tabular-nums'] }]}>{formatHours(r.hours)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        <View style={tw`mt-4 border-t border-line pt-3`}>
          <View style={tw`flex-row items-baseline justify-between`}>
            <Text style={tw`text-detail font-semibold`}>This week</Text>
            <Text style={tw`text-detail text-second`}>{formatHours(weekTotal)}</Text>
          </View>
          <View style={tw`mt-2 flex-row gap-2`}>
            {week.map((d) => (
              <View key={d.key} style={tw`flex-1 items-center gap-1`}>
                <View style={[tw`w-full items-center justify-end`, { height: CHART_HEIGHT }]}>
                  <View
                    accessibilityLabel={`${format(d.day, 'EEEE')}: ${formatHours(d.hours)}`}
                    style={[
                      tw`w-full rounded`,
                      { maxWidth: 22, height: Math.max(4, (d.hours / max) * CHART_HEIGHT) },
                      d.isToday ? tw`bg-blue` : d.hours > 0 ? tw`bg-edge` : tw`bg-line`,
                    ]}
                  />
                </View>
                <Text style={[tw`text-tag`, d.isToday ? tw`font-bold` : tw`text-second`]}>{format(d.day, 'EEEEE')}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={tw`mt-3 flex-row items-center gap-1.5`}>
          <ExternalLink size={14} color={colors.second} />
          <Text style={tw`flex-1 text-detail text-second`}>Submit your hours in JobX by {format(end, 'EEE, MMM d')}</Text>
        </View>
      </View>
    </View>
  );
}
