import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import { Text } from './Text';

const SIZES = {
  xs: { box: 24, text: 10 },
  sm: { box: 32, text: 12 },
  lg: { box: 64, text: 18 },
};

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** `ring` separates overlapping avatars, in the color of what they sit on. */
export function Avatar({ name, label, size = 'sm', ring }: { name: string; label?: string; size?: keyof typeof SIZES; ring?: 'card' | 'page' }) {
  const { colors, tw } = useTheme();
  const s = SIZES[size];
  const box = ring ? s.box + 4 : s.box;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[tw`items-center justify-center rounded-full bg-line`, ring && [tw`border-2`, { borderColor: colors[ring] }], { width: box, height: box }]}>
      <Text maxFontSizeMultiplier={1.2} style={[tw`font-bold`, { fontSize: s.text, lineHeight: s.text * 1.4 }]}>
        {label ?? initials(name)}
      </Text>
    </View>
  );
}
