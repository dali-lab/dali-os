import React from 'react';
import { View } from 'react-native';
import { useTheme, type StatusColor } from '../../theme';
import { Text } from './Text';

/** A grey tag. A status gets a colored dot in front of its label; anything else has no dot. */
export function Tag({ status, children }: { status?: StatusColor; children: React.ReactNode }) {
  const { colors, tw } = useTheme();
  return (
    <View style={tw`flex-row items-center gap-1.5 self-start rounded-full bg-grey px-2.5 py-1`}>
      {status ? <View style={[tw`h-2 w-2 rounded-full`, { backgroundColor: colors[status] }]} /> : null}
      <Text numberOfLines={1} style={tw`shrink text-tag font-semibold`}>
        {children}
      </Text>
    </View>
  );
}
