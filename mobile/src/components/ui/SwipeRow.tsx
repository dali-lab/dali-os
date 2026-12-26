import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Text } from './Text';

export interface SwipeAction {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  onPress: () => void;
}

const ACTION_WIDTH = 76;

/** A row that slides left to reveal its actions. Screen readers get the same actions as accessibility actions. */
export function SwipeRow({ actions, children }: { actions: SwipeAction[]; children: React.ReactNode }) {
  const { colors, tw } = useTheme();
  const reduced = useReducedMotion();
  const width = actions.length * ACTION_WIDTH;
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);

  const settle = (toOpen: boolean) => {
    open.current = toOpen;
    if (reduced) x.setValue(toOpen ? -width : 0);
    else Animated.spring(x, { toValue: toOpen ? -width : 0, damping: 30, stiffness: 320, useNativeDriver: true }).start();
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => {
          const start = open.current ? -width : 0;
          x.setValue(Math.max(-width - 24, Math.min(0, start + g.dx)));
        },
        onPanResponderRelease: (_, g) => {
          const start = open.current ? -width : 0;
          settle(g.vx < -0.4 || (g.vx <= 0.4 && start + g.dx < -width / 2));
        },
        onPanResponderTerminate: () => settle(open.current),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, reduced],
  );

  return (
    <View
      accessibilityActions={actions.map((a) => ({ name: a.label, label: a.label }))}
      onAccessibilityAction={(e) => actions.find((a) => a.label === e.nativeEvent.actionName)?.onPress()}>
      <View style={[tw`absolute bottom-0 right-0 top-0 flex-row`, { width }]}>
        {actions.map(({ label, icon: I, danger, onPress }) => {
          const fg = danger ? colors.danger : colors.onMain;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => {
                settle(false);
                onPress();
              }}
              style={[tw`items-center justify-center gap-1`, danger ? tw`bg-grey` : tw`bg-main`, { width: ACTION_WIDTH }]}>
              <I size={18} color={fg} />
              <Text style={[tw`text-tag font-bold`, { color: fg }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Animated.View {...responder.panHandlers} style={[tw`bg-card`, { transform: [{ translateX: x }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}
