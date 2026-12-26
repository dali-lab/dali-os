import React from 'react';
import { Pressable, View } from 'react-native';
import { MapPin } from 'lucide-react-native';
import { useTheme } from '../../theme';
import type { CalendarEvent } from '../../types/calendar';
import { CATEGORY_META, RSVP_LABEL } from '../../utils/eventCategory';
import { formatClock, formatDuration, now, toMs } from '../../utils/time';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

export function EventRow({ event, onOpen }: { event: CalendarEvent; onOpen: () => void }) {
  const { colors, tw } = useTheme();
  const isPast = toMs(event.end) < now().getTime();
  const isNow = toMs(event.start) <= now().getTime() && !isPast;
  const category = CATEGORY_META[event.category];
  const declined = event.rsvp === 'declined';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [tw`flex-row gap-3 rounded-xl border bg-card p-3`, pressed ? tw`border-edge` : tw`border-line`]}>
      <View style={tw`min-w-[62px] items-end`}>
        <Text style={[tw`font-semibold`, isPast && tw`text-second`]}>{formatClock(event.start).replace(' ', '\u00a0')}</Text>
        <Text style={tw`text-detail text-second`}>{formatDuration(event.start, event.end)}</Text>
      </View>
      <View style={[tw`w-1 rounded-full`, { backgroundColor: colors[category.color] }]} />
      <View style={tw`flex-1`}>
        <Text numberOfLines={1} style={[tw`font-semibold`, isPast && tw`text-second`, declined && tw`line-through`]}>
          {event.title}
        </Text>
        {event.location ? (
          <View style={tw`mt-0.5 flex-row items-center gap-1`}>
            <MapPin size={14} color={colors.second} />
            <Text numberOfLines={1} style={tw`flex-1 text-detail text-second`}>
              {event.location}
            </Text>
          </View>
        ) : null}
        <View style={tw`mt-1 flex-row flex-wrap items-center gap-2`}>
          <Text style={tw`text-detail text-second`}>{category.label}</Text>
          {event.rsvp === 'needs_action' ? <Tag status="waiting">{RSVP_LABEL.needs_action}</Tag> : null}
          {event.rsvp === 'tentative' ? <Tag status="unset">Maybe</Tag> : null}
          {isNow ? <Tag status="active">Now</Tag> : null}
        </View>
      </View>
    </Pressable>
  );
}
