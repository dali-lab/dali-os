import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import { Avatar } from './Avatar';

export function AvatarStack({ names, max = 5, overlap = 6, extra }: { names: string[]; max?: number; overlap?: number; extra?: number }) {
  const { tw } = useTheme();
  return (
    <View style={tw`flex-row`}>
      {names.slice(0, max).map((name, i) => (
        <View key={`${name}-${i}`} style={i > 0 ? { marginLeft: -overlap } : undefined}>
          <Avatar name={name} size="xs" ring />
        </View>
      ))}
      {extra ? (
        <View style={{ marginLeft: -overlap }}>
          <Avatar name={`${extra} more`} label={`+${extra}`} size="xs" ring />
        </View>
      ) : null}
    </View>
  );
}
