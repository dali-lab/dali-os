import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { floatShadow, useTheme } from '../../theme';
import { Text } from './Text';

/** A short status message above the tab bar; clears itself after a few seconds. */
export function Toast({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  const { colors, tw } = useTheme();
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    t.setValue(reduced ? 1 : 0);
    if (!reduced) Animated.timing(t, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    const id = setTimeout(() => dismiss.current(), 2600);
    return () => clearTimeout(id);
  }, [message, t, reduced]);

  if (!message) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        tw`absolute inset-x-0 bottom-4 items-center px-4`,
        { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
      ]}>
      <View style={[tw`max-w-full flex-row items-center gap-2 rounded-xl border border-line bg-sheet px-4 py-3`, floatShadow]}>
        <CheckCircle2 size={18} color={colors.blue} />
        <Text style={tw`shrink font-semibold`}>{message}</Text>
      </View>
    </Animated.View>
  );
}
