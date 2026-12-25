import React from 'react';
import type { TextStyle } from 'react-native';
import { useTheme } from '../../theme';
import { Text } from './Text';

/** The small label over a section or a field. */
export function Eyebrow({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  const { tw } = useTheme();
  return <Text style={[tw`text-detail font-semibold text-second`, style]}>{children}</Text>;
}
