import React from 'react';
import { Pressable, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme';

interface IconButtonProps {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  filled?: boolean;
  hitSlop?: number;
  style?: ViewStyle;
  children: React.ReactNode;
}

export function IconButton({ label, onPress, disabled, filled, hitSlop, style, children }: IconButtonProps) {
  const { tw } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={hitSlop}
      style={({ pressed }) => [
        tw`h-11 w-11 items-center justify-center rounded-lg`,
        (filled || pressed) && tw`bg-grey`,
        filled && pressed && tw`opacity-75`,
        disabled && tw`opacity-40`,
        style,
      ]}>
      {children}
    </Pressable>
  );
}
