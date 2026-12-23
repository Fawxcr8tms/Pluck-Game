/**
 * STYX's drawn parts as SVG strings: wordmark, river scene, doodles and icons.
 * Plain strings so the app (react-native-svg's SvgXml), the app icon and the web demo share one source.
 */
export const INK = '#2E2B33';
export const LIME = '#B8F400';
export const GREEN = '#01BC59';
export const CREAM = '#FFE9CB';
export const CORAL = '#FF7866';
export const YELLOW = '#FECE00';
export const PURPLE = '#8656F2';
export const PINK = '#FF8FE9';
export const FOG = '#ECECEC';

const doc = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/* ---------- wordmark: a thin "ST" that loosens up into a fat, loopy "YX" ---------- */
export const wordmarkBody = (thin, fat) => `
  <g stroke="${thin}" stroke-width="7.5">
    <path d="M47 25C42 14 13 12 13 30C13 47 49 41 49 60C49 79 18 80 10 66"/>
    <path d="M61 18H105M83 18V75"/>
  </g>
  <g stroke="${fat}" stroke-width="16">
    <path d="M121 23C120 44 128 52 139 51C151 50 157 38 158 23M158 23C160 56 153 84 134 85C121 85 119 73 130 68C143 62 160 61 172 50"/>
    <path d="M180 24C190 27 203 73 218 74M217 23C205 30 193 66 177 75"/>
  </g>`;
export const wordmark = (thin = INK, fat = PURPLE) => doc(232, 98, wordmarkBody(thin, fat));

/* ---------- a sticker with a face, half peeled off ---------- */
export const stickerFace = (fill = PINK, ink = INK) => `
  <path d="M0-46C8-46 12-35 20-34C28-33 37-40 42-33C47-26 38-18 40-10C42-2 52 3 50 11C48 20 36 18 31 25C26 32 29 43 20 46C11 49 7 38-2 38C-11 38-16 48-24 44C-32 40-27 29-32 22C-37 15-49 16-50 7C-51-2-40-5-38-13C-36-21-44-30-38-36C-32-42-23-34-16-37C-9-40-8-46 0-46Z" fill="#fff" stroke="#fff" stroke-width="13"/>
  <path d="M0-46C8-46 12-35 20-34C28-33 37-40 42-33C47-26 38-18 40-10C42-2 52 3 50 11C48 20 36 18 31 25C26 32 29 43 20 46C11 49 7 38-2 38C-11 38-16 48-24 44C-32 40-27 29-32 22C-37 15-49 16-50 7C-51-2-40-5-38-13C-36-21-44-30-38-36C-32-42-23-34-16-37C-9-40-8-46 0-46Z" fill="${fill}"/>
  <path d="M-20-9C-18-15-10-15-8-9M12-9C14-15 22-15 24-9M-14 8C-8 20 12 20 18 8" stroke="${ink}" stroke-width="5"/>`;

/* ---------- the river: one fat ribbon that ends in a hand helping itself to a sticker ---------- */
export const riverBody = (river = GREEN, ink = INK, face = PINK) => `
  <path d="M-40 226C40 170 108 256 178 214C246 172 178 132 222 104C240 93 256 95 270 101" stroke="${river}" stroke-width="52"/>
  <g transform="translate(330 78) rotate(9) scale(1.02)">${stickerFace(face, ink)}</g>
  <g stroke="${river}" stroke-width="18"><path d="M262 96C270 90 278 88 288 91M264 106C274 104 284 105 292 108M262 116C272 119 282 121 290 123"/><path d="M250 90C250 72 258 62 270 58"/></g>
  <g stroke="${ink}" stroke-width="3.4"><path d="M274 98C280 96 286 97 291 99M276 114C282 113 288 114 293 116M257 78C258 70 263 65 269 62"/></g>`;
export const river = (h = 236) => doc(390, h, riverBody());

/* ---------- doodles ---------- */
export const burst = (c = CORAL, spokes = 16) =>
  doc(100, 100, `<g stroke="${c}" stroke-width="6">${Array.from({ length: spokes }, (_, i) => `<path d="M50 32V6" transform="rotate(${(360 / spokes) * i} 50 50)"/>`).join('')}</g>`);
export const sparkles = (c = INK) =>
  doc(80, 80, `<g stroke="${c}" stroke-width="4.5"><path d="M50 6C51 20 55 24 68 26C55 28 51 32 50 46C49 32 45 28 32 26C45 24 49 20 50 6Z"/><path d="M20 42C21 51 23 54 32 55C23 56 21 59 20 68C19 59 17 56 8 55C17 54 19 51 20 42Z"/></g>`);
export const drips = (c = INK) =>
  doc(80, 60, `<g stroke="${c}" stroke-width="4.5"><path d="M16 50C6 36 6 22 12 18C19 14 24 30 22 48Z"/><path d="M36 46C34 26 38 8 46 8C54 9 50 30 42 47Z"/><path d="M54 50C60 36 70 26 75 31C79 37 68 48 56 54Z"/></g>`);
export const underline = (c = INK) => doc(160, 24, `<path d="M6 9C50 4 110 4 154 8M46 19C80 15 110 15 134 18" stroke="${c}" stroke-width="5"/>`);
export const lasso = (c = PURPLE) => doc(200, 60, `<path d="M150 12C90 0 8 8 8 30C8 54 96 58 150 50C204 42 202 14 128 8C90 5 50 8 24 14" stroke="${c}" stroke-width="4"/>`);
export const scribble = (c = INK) => doc(120, 80, `<path d="M8 62C4 34 26 22 32 40C38 58 18 66 24 44C30 20 54 14 58 34C62 54 42 58 48 36C54 12 80 8 82 28C84 48 66 50 72 30C78 12 100 10 112 24M96 14L113 25L101 41" stroke="${c}" stroke-width="5"/>`);

/* ---------- icons: same marker line as the doodles, 24 px grid ---------- */
const ICONS = {
  live: '<circle cx="12" cy="12" r="4.2" fill="C" stroke="none"/><path d="M5.6 5.4C2 9 2 15 5.6 18.6M18.4 5.4C22 9 22 15 18.4 18.6"/>',
  video: '<path d="M3.4 7.6C3.4 6 4.2 5.4 5.6 5.4H13.8C15.4 5.4 16 6 16 7.6V16.4C16 18 15.4 18.6 13.8 18.6H5.6C4.2 18.6 3.4 18 3.4 16.4Z"/><path d="M16 10.6L20.8 7.4V16.6L16 13.4"/>',
  shot: '<path d="M4 8.5V5.5C4 4.4 4.6 4 5.5 4H8.5M15.5 4H18.5C19.6 4 20 4.6 20 5.5V8.5M20 15.5V18.5C20 19.6 19.4 20 18.5 20H15.5M8.5 20H5.5C4.4 20 4 19.4 4 18.5V15.5"/><path d="M9 11C9.4 9.8 10.4 9.8 10.8 11M13.4 11C13.8 9.8 14.8 9.8 15.2 11M9.4 14.2C10.6 16 13.6 16 14.8 14.2"/>',
  paste: '<path d="M8.4 5H6.4C5.4 5 5 5.6 5 6.5V19C5 20 5.5 20.6 6.5 20.6H17.5C18.5 20.6 19 20 19 19V6.5C19 5.5 18.5 5 17.6 5H15.6"/><path d="M9 3.4H15V6.8H9Z"/><path d="M8.8 12H15.2M8.8 15.8H13"/>',
  link: '<path d="M10 13.8C11.6 15.6 14.2 15.6 15.8 14L19 10.8C22.4 7 17.4 2 13.4 5.2L12.4 6.2M14 10.2C12.4 8.4 9.8 8.4 8.2 10L5 13.2C1.6 17 6.6 22 10.6 18.8L11.6 17.8"/>',
  share: '<path d="M12 15.5V3.6M7.4 8L12 3.4L16.6 8M4.8 13.4V18.6C4.8 20 5.6 20.6 7 20.6H17C18.4 20.6 19.2 20 19.2 18.6V13.4"/>',
  copy: '<path d="M9 9.4C9 8.6 9.4 8.4 10 8.4H19C19.8 8.4 20.4 8.8 20.4 9.6V19C20.4 20 19.8 20.4 19 20.4H10.2C9.4 20.4 9 20 9 19.2Z"/><path d="M5.6 15.6C4.2 15.6 3.6 15 3.6 14V5C3.6 4 4.2 3.6 5 3.6H14C15 3.6 15.6 4.2 15.6 5.4"/>',
  photos: '<path d="M4 5.4C4 4.4 4.6 4 5.4 4H18.6C19.6 4 20 4.6 20 5.4V18.6C20 19.6 19.4 20 18.6 20H5.4C4.4 20 4 19.4 4 18.6Z"/><path d="M4.4 16.6L9 11.8L13 16M12 14.8L15 12L19.6 16.4"/><circle cx="14.8" cy="8.2" r="1.3"/>',
  chat: '<path d="M12 3.8C17 3.8 20.6 7 20.6 11.6C20.6 16.2 17 19.4 12 19.4C10.6 19.4 9.4 19.2 8.2 18.6L3.8 20.4L5 16.4C4 15 3.4 13.4 3.4 11.6C3.4 7 7 3.8 12 3.8Z"/><path d="M8.6 12.4C10 14.8 14 14.8 15.4 12.4"/>',
  heart: '<path d="M12 20C5 15.4 2.8 11.6 4 8C5.4 4.2 10 4.4 12 8C14 4.4 18.6 4.2 20 8C21.2 11.6 19 15.4 12 20Z"/>',
  heartFull: '<path fill="C" d="M12 20C5 15.4 2.8 11.6 4 8C5.4 4.2 10 4.4 12 8C14 4.4 18.6 4.2 20 8C21.2 11.6 19 15.4 12 20Z"/>',
  scissors: '<circle cx="6.4" cy="17.4" r="2.8"/><circle cx="17.6" cy="17.4" r="2.8"/><path d="M8 15L16.6 3.6M16 15L7.4 3.6"/>',
  check: '<path d="M5 12.8L10 17.6L19 6.8"/>',
  plus: '<path d="M12 4.4V19.6M4.4 12H19.6"/>',
  close: '<path d="M5.6 5.6L18.4 18.4M18.4 5.6L5.6 18.4"/>',
  back: '<path d="M14.8 4.8L7.4 12L14.8 19.2"/>',
};
export const icon = (name, c = INK, weight = 2.2) => doc(24, 24, `<g stroke="${c}" stroke-width="${weight}">${ICONS[name].replace(/fill="C"/g, `fill="${c}"`)}</g>`);

/** The sticker blob on its own: app icon, empty states, and (without a face) the round "+" button. */
export const faceSticker = (fill = PINK) => doc(124, 124, `<g transform="translate(62 62)">${stickerFace(fill)}</g>`);
export const blob = (fill = PURPLE) => doc(108, 108, `<g transform="translate(54 54)" fill="${fill}">${stickerFace(fill).match(/<path d="[^"]+"/)[0]}/></g>`);
