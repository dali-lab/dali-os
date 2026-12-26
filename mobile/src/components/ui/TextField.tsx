import React, { useState } from 'react';
import { TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { fonts, useTheme } from '../../theme';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  style?: ViewStyle;
}

export function TextField({ leading, trailing, style, multiline, onFocus, onBlur, ...rest }: TextFieldProps) {
  const { colors, tw } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[tw`min-h-12 flex-row items-center gap-2 rounded-lg border bg-field px-3`, focused ? tw`border-blue` : tw`border-edge`, style]}>
      {leading}
      <TextInput
        {...rest}
        multiline={multiline}
        placeholderTextColor={colors.faint}
        selectionColor={colors.blue}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          tw`min-w-0 flex-1 self-stretch py-2.5 text-[15px] text-text`,
          { fontFamily: fonts.regular, textAlignVertical: multiline ? 'top' : 'center' },
        ]}
      />
      {trailing}
    </View>
  );
}
