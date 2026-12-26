import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import { Avatar } from './Avatar';

const OVERLAP = 4;

export function AvatarStack({ names, max = 5, extra }: { names: string[]; max?: number; extra?: number }) {
  const { tw } = useTheme();
  return (
    <View style={tw`flex-row`}>
      {names.slice(0, max).map((name, i) => (
        <View key={`${name}-${i}`} style={i > 0 ? { marginLeft: -OVERLAP } : undefined}>
          <Avatar name={name} size="xs" ring="card" />
        </View>
      ))}
      {extra ? (
        <View style={{ marginLeft: -OVERLAP }}>
          <Avatar name={`${extra} more`} label={`+${extra}`} size="xs" ring="card" />
        </View>
      ) : null}
    </View>
  );
}
