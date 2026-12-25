import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { useTheme } from '../theme';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';

interface NavHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  trailing?: React.ReactNode;
}

export function NavHeader({ title, subtitle, onBack, trailing }: NavHeaderProps) {
  const { colors, tw } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[tw`border-b border-line bg-page`, { paddingTop: insets.top }]}>
      <View style={tw`min-h-14 flex-row items-center gap-1 px-2 py-1`}>
        <IconButton label="Back" onPress={onBack}>
          <ChevronLeft size={24} color={colors.text} />
        </IconButton>
        <View style={tw`flex-1`}>
          <Text accessibilityRole="header" numberOfLines={1} style={tw`text-heading font-bold`}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={tw`text-detail text-second`}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
    </View>
  );
}
