import { useColorScheme } from 'react-native';
import { create, type TailwindFn } from 'twrnc';

const buildConfig = require('../tailwind.config.js');

const light = {
  page: '#f1f4f8',
  card: '#ffffff',
  sheet: '#ffffff',
  field: '#ffffff',
  well: '#e3e9f0',
  thumb: '#ffffff',
  line: '#ccd7e2',
  edge: '#8496a8',
  text: '#13293a',
  second: '#4d5c69',
  faint: '#586a7b',
  blue: '#2f5fb5',
  tint: '#cedef6',
  main: '#2f5fb5',
  onMain: '#ffffff',
  grey: 'rgba(19,41,58,0.08)',
  danger: '#b02e27',
  dangerFill: 'rgba(19,41,58,0.08)',
  scrim: 'rgba(19,41,58,0.45)',
  unset: '#6d7f91',
  queued: '#7c5ce0',
  active: '#00908e',
  waiting: '#a86400',
  done: '#23875b',
  stopped: '#c0362f',
};

type Palette = typeof light;

const dark: Palette = {
  page: '#1c1f26',
  card: '#272b34',
  sheet: '#313540',
  field: '#1c1f26',
  well: '#12141a',
  thumb: '#3c414d',
  line: '#3b404c',
  edge: '#808694',
  text: '#ebecf1',
  second: '#b7bac2',
  faint: '#9ca1ae',
  blue: '#8fb6f2',
  tint: '#394255',
  main: '#8fb6f2',
  onMain: '#1a3464',
  grey: 'rgba(255,255,255,0.09)',
  danger: '#ff8f8f',
  // Lighter than `grey` so red text keeps 4.5:1 on a sheet.
  dangerFill: 'rgba(255,255,255,0.05)',
  scrim: 'rgba(0,0,0,0.6)',
  unset: '#9a9aa8',
  queued: '#a48bf0',
  active: '#2fc7c4',
  waiting: '#f2b84b',
  done: '#6ccb95',
  stopped: '#ff6b6b',
};

export type StatusColor = 'unset' | 'queued' | 'active' | 'waiting' | 'done' | 'stopped';

/** DALI brand colors, the same in both schemes. Only the launch and loading screens, the pass and the tiles use them. */
export const brand = {
  coolWhite: '#F5F9FF',
  coolBlack: '#0B1C29',
  navy: '#0C4876',
  darkNavy: '#083858',
  teal: '#24B1B1',
  paleTeal: '#8CE0D6',
  coral: '#E45768',
  lightCoral: '#F97979',
  paleCoral: '#FFA89C',
  yellow: '#FFCF88',
  lightYellow: '#FFF3B5',
  green: '#64B598',
  lightGreen: '#A2D483',
  purple: '#CA60AC',
  lightPurple: '#E68FBE',
  white: '#FFFFFF',
  paleBlue: '#B1CCF6',
  inkBlue: '#1A3464',
};

export const fonts = {
  regular: 'Mulish_400Regular',
  semibold: 'Mulish_600SemiBold',
  bold: 'Mulish_700Bold',
};

/** For things that float over a screen, never for cards. */
export const floatShadow = { shadowColor: '#101828', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 };

export interface Theme {
  tw: TailwindFn;
  colors: Palette;
  dark: boolean;
}

const themes: Record<'light' | 'dark', Theme> = {
  light: { tw: create(buildConfig({ palette: light, brand })), colors: light, dark: false },
  dark: { tw: create(buildConfig({ palette: dark, brand })), colors: dark, dark: true },
};

/** The phone's current light or dark theme. */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? themes.dark : themes.light;
}
