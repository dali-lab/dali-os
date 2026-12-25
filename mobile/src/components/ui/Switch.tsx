import React from 'react';
import { Switch as RNSwitch, type SwitchProps } from 'react-native';
import { useTheme } from '../../theme';

export function Switch(props: SwitchProps) {
  const { colors } = useTheme();
  return <RNSwitch trackColor={{ true: colors.blue, false: colors.edge }} thumbColor={colors.card} ios_backgroundColor={colors.edge} {...props} />;
}
