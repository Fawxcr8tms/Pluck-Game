import { useColorScheme } from 'react-native';
import { CORAL, CREAM, FOG, GREEN, INK, LIME, PINK, PURPLE, YELLOW } from './art';

/**
 * STYX's look: flat fields of loud colour, big soft corners, a thin-meets-fat type mix and marker doodles.
 * The loud colours are the same in light and dark mode and always carry INK text (white on PURPLE);
 * only the quiet surfaces below them switch.
 */
const light = { bg: FOG, card: '#FFFFFF', text: INK, muted: '#66606E', border: '#D6D3DA', chip: '#FFFFFF', accent: PURPLE, accentText: '#FFFFFF' };
const dark = { bg: '#1D1A22', card: '#2A2631', text: '#FFF3E2', muted: '#B9B0C4', border: '#433C4E', chip: '#2A2631', accent: '#A583FF', accentText: '#1D1A22' };

export function useTheme() {
  return useColorScheme() === 'dark' ? dark : light;
}

export const FONT = {
  thin: 'Quicksand_400Regular',
  body: 'Quicksand_600SemiBold',
  bold: 'Quicksand_700Bold',
  fat: 'Fredoka_600SemiBold',
};

const TILES = [PINK, CREAM, YELLOW, '#B79BFA', LIME, CORAL];

/** Every sticker keeps the same tile colour everywhere it appears. */
export function tileFor(key = '') {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return TILES[h % TILES.length];
}

export const PLATFORM_LABEL = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  x: 'X',
  reddit: 'Reddit',
  web: 'Web',
  manual: 'Captured',
};

export { CORAL, CREAM, GREEN, INK, LIME, PINK, PURPLE, YELLOW };
