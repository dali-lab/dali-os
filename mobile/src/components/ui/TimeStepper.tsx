import React from 'react';
import { View } from 'react-native';
import { addMinutes, format } from 'date-fns';
import { Minus, Plus } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { Eyebrow } from './Eyebrow';
import { IconButton } from './IconButton';
import { Text } from './Text';

export const STEP_MINUTES = 15;

/** A time of day, moved in 15-minute steps. */
export function TimeStepper({ label, value, onChange, disabled }: { label: string; value: Date; onChange: (d: Date) => void; disabled?: boolean }) {
  const { colors, tw } = useTheme();
  return (
    <View style={tw`flex-1`}>
      <Eyebrow>{label}</Eyebrow>
      <View style={[tw`mt-1.5 min-h-12 flex-row items-center justify-between rounded-lg border border-edge bg-field`, disabled && tw`opacity-50`]}>
        <IconButton label={`${label} ${STEP_MINUTES} minutes earlier`} disabled={disabled} onPress={() => onChange(addMinutes(value, -STEP_MINUTES))}>
          <Minus size={16} color={colors.text} />
        </IconButton>
        <Text numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`${label} ${format(value, 'h:mm a')}`} style={[tw`-mx-1.5 shrink font-semibold`, { fontVariant: ['tabular-nums'] }]}>
          {format(value, 'h:mm a')}
        </Text>
        <IconButton label={`${label} ${STEP_MINUTES} minutes later`} disabled={disabled} onPress={() => onChange(addMinutes(value, STEP_MINUTES))}>
          <Plus size={16} color={colors.text} />
        </IconButton>
      </View>
    </View>
  );
}
