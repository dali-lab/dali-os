import React from 'react';
import { ActivityIndicator, Pressable, type ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { brand, useTheme } from '../../theme';
import { Text } from './Text';

export type ButtonVariant = 'main' | 'onNavy' | 'grey' | 'danger' | 'plain';

interface ButtonProps {
  children: React.ReactNode;
  onPress?: () => void;
  variant?: ButtonVariant;
  leftIcon?: LucideIcon;
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

export function Button({ children, onPress, variant = 'main', leftIcon: Left, fullWidth, disabled, loading, style }: ButtonProps) {
  const { colors, tw } = useTheme();
  const { bg, fg } = {
    main: { bg: colors.main, fg: colors.onMain },
    onNavy: { bg: brand.paleBlue, fg: brand.inkBlue },
    grey: { bg: colors.grey, fg: colors.text },
    danger: { bg: colors.dangerFill, fg: colors.danger },
    plain: { bg: 'transparent', fg: colors.blue },
  }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        tw`min-h-12 flex-row items-center justify-center gap-2 rounded-lg px-4 py-2`,
        { backgroundColor: bg },
        fullWidth ? tw`w-full` : tw`self-start`,
        pressed && tw`opacity-75`,
        inactive && tw`opacity-50`,
        style,
      ]}>
      {loading ? <ActivityIndicator size="small" color={fg} /> : Left ? <Left size={18} color={fg} /> : null}
      <Text style={[tw`shrink text-center font-bold`, { color: fg }]}>{children}</Text>
    </Pressable>
  );
}
