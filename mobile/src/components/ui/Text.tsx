import React, { createContext, useContext } from 'react';
import { Text as RNText, StyleSheet, type TextProps } from 'react-native';
import { fonts, useTheme } from '../../theme';

const InsideText = createContext(false);

// Each weight ships as its own font family, and Android ignores fontWeight on custom fonts.
function familyFor(weight: number) {
  if (weight >= 700) return fonts.bold;
  return weight >= 500 ? fonts.semibold : fonts.regular;
}

export function Text({ style, ...rest }: TextProps) {
  const { tw } = useTheme();
  const nested = useContext(InsideText);
  const flat = StyleSheet.flatten(style) ?? {};
  const weight = Number(flat.fontWeight === 'bold' ? 700 : flat.fontWeight ?? 400);
  return (
    <InsideText.Provider value>
      <RNText {...rest} style={[!nested && tw`text-body text-text`, flat, { fontFamily: familyFor(weight), fontWeight: undefined }]} />
    </InsideText.Provider>
  );
}
