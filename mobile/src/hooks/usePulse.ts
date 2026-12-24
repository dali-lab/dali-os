import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { useReducedMotion } from './useReducedMotion';

/** An opacity that blinks between 1 and `low`, and holds at 1 when the phone asks for less motion. */
export function usePulse(low: number): Animated.Value {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    t.setValue(1);
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: low, duration: 600, useNativeDriver: true }),
        Animated.timing(t, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t, low, reduced]);
  return t;
}
