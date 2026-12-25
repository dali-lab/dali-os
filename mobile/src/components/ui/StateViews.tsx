import React from 'react';
import { ActivityIndicator, View, type ViewStyle } from 'react-native';
import { CloudOff, RefreshCw, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { Button } from './Button';
import { Text } from './Text';

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  const { colors, tw } = useTheme();
  return (
    <View accessibilityLabel={label} style={tw`flex-1 items-center justify-center py-16`}>
      <ActivityIndicator color={colors.blue} />
    </View>
  );
}

function StateMessage({ icon: I, title, message }: { icon?: LucideIcon; title?: string; message: string }) {
  const { colors, tw } = useTheme();
  return (
    <>
      {I ? <I size={28} color={colors.faint} /> : null}
      {title ? <Text style={[tw`text-center text-heading font-bold`, I && tw`mt-2`]}>{title}</Text> : null}
      <Text style={[tw`text-center text-second`, title ? tw`mt-1` : null]}>{message}</Text>
    </>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { tw } = useTheme();
  return (
    <View style={tw`items-center px-8 py-16`}>
      <StateMessage icon={CloudOff} title="Couldn’t load this" message={message} />
      <Button variant="grey" leftIcon={RefreshCw} onPress={onRetry} style={tw`mt-4 self-center`}>
        Try again
      </Button>
    </View>
  );
}

/** What a list or screen says when it has nothing to show. `card` draws it as a card in the list's place. */
export function EmptyState({ card, style, ...message }: { icon?: LucideIcon; title?: string; message: string; card?: boolean; style?: ViewStyle }) {
  const { tw } = useTheme();
  return (
    <View style={[tw`items-center`, card ? tw`rounded-xl border border-line bg-card px-4 py-6` : tw`px-8 py-16`, style]}>
      <StateMessage {...message} />
    </View>
  );
}
