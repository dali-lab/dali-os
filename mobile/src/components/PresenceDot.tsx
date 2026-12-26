import React from 'react';
import { View } from 'react-native';
import { useTheme, type StatusColor } from '../theme';
import type { Presence } from '../types/user';

export const PRESENCE_META: Record<Presence, { label: string; color: StatusColor }> = {
  active: { label: 'Active', color: 'active' },
  away: { label: 'Away', color: 'waiting' },
  offline: { label: 'Offline', color: 'unset' },
};

export function PresenceDot({ presence }: { presence: Presence }) {
  const { colors, tw } = useTheme();
  const { label, color } = PRESENCE_META[presence];
  return (
    <View
      accessibilityLabel={label}
      style={[tw`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-page`, { backgroundColor: colors[color] }]}
    />
  );
}
