import React from 'react';
import { Pressable, ScrollView, type PressableProps, type ViewStyle } from 'react-native';
import { format } from 'date-fns';
import { useTheme } from '../../theme';
import { Text } from './Text';

interface ChoiceProps extends Omit<PressableProps, 'children' | 'style'> {
  selected: boolean;
  label?: string;
  style?: ViewStyle;
  children?: React.ReactNode;
}

/** One option in a pick-one group: a blue tint and edge when picked. */
export function Choice({ selected, label, style, children, disabled, ...rest }: ChoiceProps) {
  const { tw } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: disabled ?? undefined }}
      disabled={disabled}
      {...rest}
      style={({ pressed }) => [
        tw`min-h-11 flex-row items-center justify-center gap-2 rounded-lg border px-3 py-2`,
        selected ? tw`border-blue bg-tint` : tw`border-edge bg-field`,
        pressed && tw`opacity-75`,
        style,
      ]}>
      {children}
      {label ? <Text style={[tw`shrink`, selected && tw`font-bold`]}>{label}</Text> : null}
    </Pressable>
  );
}

/** A row of days to pick from that scrolls sideways, for use inside a sheet. */
export function DayPicker({ days, isSelected, onSelect }: { days: Date[]; isSelected: (day: Date) => boolean; onSelect: (day: Date) => void }) {
  const { tw } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={tw`-mx-5 mt-2`} contentContainerStyle={tw`gap-2 px-5`}>
      {days.map((d) => {
        const selected = isSelected(d);
        return (
          <Choice
            key={d.toISOString()}
            selected={selected}
            accessibilityLabel={format(d, 'EEEE, MMMM d')}
            onPress={() => onSelect(d)}
            style={tw`min-w-12 flex-col gap-0 px-2`}>
            <Text style={[tw`text-tag`, !selected && tw`text-second`]}>{format(d, 'EEE')}</Text>
            <Text style={tw`font-bold`}>{format(d, 'd')}</Text>
          </Choice>
        );
      })}
    </ScrollView>
  );
}
