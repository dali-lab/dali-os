import React from 'react';
import { View } from 'react-native';
import { Clock, MapPin } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useMembers } from '../../contexts/useMembers';
import type { CalendarEvent } from '../../types/calendar';
import { formatCountdown, formatTimeRange } from '../../utils/time';
import { AvatarStack } from '../ui/AvatarStack';
import { Button } from '../ui/Button';
import { Eyebrow } from '../ui/Eyebrow';
import { Text } from '../ui/Text';

export function UpNextCard({ event, onOpen }: { event: CalendarEvent; onOpen: () => void }) {
  const { colors, tw } = useTheme();
  const { getMember } = useMembers();
  return (
    <View style={tw`px-4 pt-4`}>
      <View style={tw`rounded-xl border border-line bg-card p-4`}>
        <Eyebrow>Up next · {formatCountdown(event.start)}</Eyebrow>
        <Text style={tw`mt-1 text-heading font-bold`}>{event.title}</Text>
        <View style={tw`mt-2 gap-1`}>
          <View style={tw`flex-row items-center gap-1.5`}>
            <Clock size={16} color={colors.second} />
            <Text style={tw`flex-1 text-second`}>{formatTimeRange(event.start, event.end)}</Text>
          </View>
          {event.location ? (
            <View style={tw`flex-row items-center gap-1.5`}>
              <MapPin size={16} color={colors.second} />
              <Text style={tw`flex-1 text-second`}>{event.location}</Text>
            </View>
          ) : null}
        </View>
        <View style={tw`mt-3 flex-row items-center justify-between gap-3`}>
          <AvatarStack names={event.attendeeIds.map((id) => getMember(id)?.name ?? '?')} overlap={6} />
          <Button variant="grey" onPress={onOpen}>
            View details
          </Button>
        </View>
      </View>
    </View>
  );
}
