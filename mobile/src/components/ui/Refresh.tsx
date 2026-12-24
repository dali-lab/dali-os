import React from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';
import { useTheme } from '../../theme';

export function Refresh(props: RefreshControlProps) {
  const { colors } = useTheme();
  return <RefreshControl tintColor={colors.blue} colors={[colors.blue]} progressBackgroundColor={colors.sheet} {...props} />;
}
