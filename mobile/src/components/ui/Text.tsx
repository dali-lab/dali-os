import React from 'react';
import { Text as RNText, StyleSheet, type TextProps } from 'react-native';
import { fonts } from '../../theme';

// Each weight ships as its own font family, and Android ignores fontWeight on custom fonts.
function familyFor(weight: number) {
  if (weight >= 700) return fonts.bold;
  return weight >= 500 ? fonts.semibold : fonts.regular;
}

export function Text({ style, ...rest }: TextProps) {
  const flat = StyleSheet.flatten(style) ?? {};
  const weight = Number(flat.fontWeight === 'bold' ? 700 : flat.fontWeight ?? 400);
  return <RNText {...rest} style={[flat, { fontFamily: familyFor(weight), fontWeight: undefined }]} />;
}
