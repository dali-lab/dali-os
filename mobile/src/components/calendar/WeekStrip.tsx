import React from 'react';
import { Pressable, View } from 'react-native';
import { addDays, format, isSameDay } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../../theme';
import type { CalendarEvent } from '../../types/calendar';
import { now } from '../../utils/time';
import { IconButton } from '../ui/IconButton';
import { Text } from '../ui/Text';

interface WeekStripProps {
  weekStart: Date;
  selected: Date;
  events: CalendarEvent[];
  onSelect: (day: Date) => void;
  onPrev: () => void;
  onNext: () => void;
}

export function WeekStrip({ weekStart, selected, events, onSelect, onPrev, onNext }: WeekStripProps) {
  const { colors, tw } = useTheme();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  return (
    <View style={tw`flex-row items-center border-b border-line bg-page pb-2`}>
      <IconButton label="Previous week" onPress={onPrev} hitSlop={4} style={tw`w-10`}>
        <ChevronLeft size={20} color={colors.text} />
      </IconButton>
      <View accessibilityLabel="Choose a day" style={tw`flex-1 flex-row`}>
        {days.map((day) => {
          const isSelected = isSameDay(day, selected);
          const isToday = isSameDay(day, now());
          const count = events.filter((e) => !e.isAllDay && isSameDay(new Date(e.start), day)).length;
          return (
            <Pressable
              key={day.toISOString()}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${format(day, 'EEEE, MMMM d')}${count ? `, ${count} events` : ''}`}
              onPress={() => onSelect(day)}
              style={({ pressed }) => [
                tw`min-h-14 flex-1 items-center justify-center gap-0.5 rounded-lg py-1.5`,
                isSelected ? tw`bg-tint` : pressed ? tw`bg-grey` : null,
              ]}>
              <Text maxFontSizeMultiplier={1.4} style={[tw`text-tag`, isSelected ? tw`text-text` : tw`text-second`]}>
                {format(day, 'EEEEE')}
              </Text>
              <Text maxFontSizeMultiplier={1.4} style={[isSelected || isToday ? tw`font-bold` : tw`font-semibold`, isToday && !isSelected && tw`text-blue`]}>
                {format(day, 'd')}
              </Text>
              <View style={tw`h-1 flex-row gap-0.5`}>
                {Array.from({ length: Math.min(count, 3) }).map((_, i) => (
                  <View key={i} style={tw`h-1 w-1 rounded-full bg-blue`} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      <IconButton label="Next week" onPress={onNext} hitSlop={4} style={tw`w-10`}>
        <ChevronRight size={20} color={colors.text} />
      </IconButton>
    </View>
  );
}
