import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import iconSvg from "../../../public/icon-blue.svg?raw";
import { ART_TOKENS } from "~/components/cover/art-tokens";
import { CoverThumb } from "~/components/cover/CoverThumb";
import { PATTERN_IDS, isPatternCover, patternCoverUrl } from "~/components/cover/CoverPattern";
import { escapeHtml } from "~/lib/pdf/print-html.server";
import { LINK_PREVIEW_SIZE as SIZE } from "~/lib/preview-image/link-preview-tags";
import { MULISH_CSS } from "~/lib/preview-image/preview-fonts.server";
import { hashSeed } from "~/lib/seeded-random";

export type OfferingPreviewCard = {
  id: string;
  title: string;
  type: string;
  coverUrl: string | null;
  when: string;
  signUp: string;
  signUpsOpen: boolean;
  pills: string[];
};

const COVER_TOKENS = Object.entries(ART_TOKENS)
  .map(([name, value]) => `${name}: ${value};`)
  .join(" ");

const CSS = `
  :root { ${COVER_TOKENS} }
  * { box-sizing: border-box; }
  body { margin: 0; width: ${SIZE.w}px; height: ${SIZE.h}px; overflow: hidden; position: relative; background: #f3f6f9; color: #13293a; font-family: Mulish, "Noto Sans", sans-serif; }
  .cover { position: relative; height: 290px; }
  .cover > :first-child { display: block; width: 100%; height: 100%; object-fit: cover; }
  .chip { position: absolute; top: 32px; display: flex; align-items: center; gap: 12px; padding: 10px 24px; border-radius: 99px; background: #fff; font-size: 26px; line-height: 34px; font-weight: 700; }
  .chip i { width: 14px; height: 14px; border-radius: 50%; background: #78899a; }
  .chip i.open { background: #0f7a4d; }
  .body { padding: 34px 64px 0; }
  h1 { margin: 0; font-size: 54px; line-height: 64px; font-weight: 800; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  h1.long { font-size: 44px; line-height: 52px; }
  p { margin: 12px 0 0; font-size: 30px; line-height: 40px; color: #4d5c69; }
  .pills { position: absolute; left: 64px; bottom: 36px; display: flex; gap: 12px; }
  .pills span { max-width: 460px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 8px 22px; border-radius: 99px; background: #e2e9f0; font-size: 25px; line-height: 34px; font-weight: 600; }
  .logo { position: absolute; right: 64px; bottom: 32px; width: 60px; height: 60px; }
  .logo svg { width: 100%; height: 100%; }
`;

const LONG_TITLE = 34;

/** The offering's card from the education pages. Shows the uploaded photo or chosen pattern; without either, a pattern picked by its id. */
export function offeringPreviewMarkup(card: OfferingPreviewCard, photo: string | null): string {
  const pattern = isPatternCover(card.coverUrl) ? card.coverUrl : patternCoverUrl(PATTERN_IDS[hashSeed(card.id) % PATTERN_IDS.length]!);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><style>${MULISH_CSS}${CSS}</style></head><body>
<div class="cover">${photo ? `<img src="${photo}" alt="" />` : renderToStaticMarkup(createElement(CoverThumb, { url: pattern }))}
<div class="chip" style="left:64px"><i${card.signUpsOpen ? ' class="open"' : ""}></i>${escapeHtml(card.signUp)}</div>
<div class="chip" style="right:64px">${escapeHtml(card.type)}</div></div>
<div class="body"><h1${card.title.length > LONG_TITLE ? ' class="long"' : ""}>${escapeHtml(card.title)}</h1><p>${escapeHtml(card.when)}</p></div>
<div class="pills">${card.pills.map((pill) => `<span>${escapeHtml(pill)}</span>`).join("")}</div>
<div class="logo">${iconSvg}</div></body></html>`;
}
