import mulishLatin from "~/lib/preview-image/fonts/mulish-latin.woff2?inline";
import mulishLatinExt from "~/lib/preview-image/fonts/mulish-latin-ext.woff2?inline";

export const MULISH_CSS = `
  @font-face { font-family: Mulish; font-weight: 400 800; src: url(${mulishLatinExt}) format("woff2"); unicode-range: U+0100-02BA, U+02BD-02C5, U+1E00-1EFF, U+20A0-20C0; }
  @font-face { font-family: Mulish; font-weight: 400 800; src: url(${mulishLatin}) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212; }`;
