import auldLangSyne from '~/assets/landing/winterim/auld-lang-syne.mp3'
import bleakMidwinter from '~/assets/landing/winterim/bleak-midwinter.mp3'
import christmasMelodies from '~/assets/landing/winterim/christmas-melodies.mp3'
import christmasTree from '~/assets/landing/winterim/christmas-tree.mp3'
import jingle from '~/assets/landing/winterim/jingle.mp3'
import vivaldi from '~/assets/landing/winterim/vivaldi.mp3'
import weWish from '~/assets/landing/winterim/we-wish.mp3'
import wenceslas from '~/assets/landing/winterim/wenceslas.mp3'

/*
 * The record player's records: mostly secular winter music, all public domain in the US. The band
 * recordings are US government works, the Vivaldi carries its owner's public domain mark, and the
 * 1916 record predates 1926. The files are loudness-matched, 64 kbps re-encodes of the originals.
 */

export type Track = { title: string; src: string; source: string }

const COMMONS = 'https://commons.wikimedia.org/wiki/File:'

export const TRACKS: readonly Track[] = [
  {
    title: 'Winter: Largo',
    src: vivaldi,
    source: `${COMMONS}The_Modena_Chamber_Orchestra_-_Vivaldi%27s_Winter,_RV_297_-_II._Largo.ogg`,
  },
  {
    title: 'O Christmas Tree',
    src: christmasTree,
    source: `${COMMONS}Oh_Christmas_Tree_-_Raptor_-_United_States_Air_Force_Heartland_of_America_Band.mp3`,
  },
  {
    title: 'Jingle Bells',
    src: jingle,
    source: `${COMMONS}Jingle_Bells_(2020)_-_Starlifter_and_Roots_in_Blue_-_United_States_Air_Force_Band_of_Mid-America.mp3`,
  },
  {
    title: 'In the Bleak Midwinter',
    src: bleakMidwinter,
    source: `${COMMONS}In_the_Bleak_Midwinter_-_Stellar_Brass_-_United_States_Air_Force_Band_of_the_Rockies.mp3`,
  },
  {
    title: 'Good King Wenceslas',
    src: wenceslas,
    source: `${COMMONS}Good_King_Wenceslas_and_His_Merry_Band_-_Airmen_of_Note_-_United_States_Air_Force_Band.mp3`,
  },
  {
    title: 'Christmas Melodies',
    src: christmasMelodies,
    source: 'https://www.loc.gov/item/jukebox-654944/',
  },
  {
    title: 'We Wish You a Merry Christmas',
    src: weWish,
    source: `${COMMONS}We_Wish_You_a_Merry_Christmas_(2020)_-_Starlifter_and_Roots_in_Blue_-_United_States_Air_Force_Band_of_Mid-America.mp3`,
  },
  {
    title: 'Auld Lang Syne',
    src: auldLangSyne,
    source: `${COMMONS}Auld_Land_Syne_(2020)_-_Starlifter_and_Roots_in_Blue_-_United_States_Air_Force_Band_of_Mid-America.mp3`,
  },
]

export function nextTrack(index: number): number {
  return (index + 1) % TRACKS.length
}
