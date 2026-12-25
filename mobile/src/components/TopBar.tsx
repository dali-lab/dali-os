import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { useMembers } from '../contexts/useMembers';
import { Avatar } from './ui/Avatar';
import { Text } from './ui/Text';
import { PresenceDot } from './PresenceDot';

interface TopBarProps {
  title: string;
  actions?: React.ReactNode;
  onOpenProfile: () => void;
}

export function TopBar({ title, actions, onOpenProfile }: TopBarProps) {
  const { tw } = useTheme();
  const insets = useSafeAreaInsets();
  const { getMember, meId } = useMembers();
  const me = getMember(meId);
  return (
    <View style={[tw`bg-page`, { paddingTop: insets.top }]}>
      <View style={tw`min-h-14 flex-row items-center justify-between gap-3 pl-4 pr-2.5`}>
        <Text accessibilityRole="header" numberOfLines={1} style={tw`flex-1 text-title font-bold`}>
          {title}
        </Text>
        <View style={tw`flex-row items-center`}>
          {actions}
          {me ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Open your profile" onPress={onOpenProfile} style={tw`h-11 w-11 items-center justify-center`}>
              <View>
                <Avatar name={me.name} size="sm" />
                <PresenceDot presence={me.presence} />
              </View>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}
