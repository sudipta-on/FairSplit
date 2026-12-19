/**
 * Instrument Sans, the body font, has no ₹ glyph, so every rupee sign in body text used to be drawn
 * in whatever fallback font the device had (on Linux and Android it visibly changed shape).
 * Bricolage Grotesque, the display font that already ships with the app, has one. This adds a face
 * to the Instrument Sans family that covers only U+20B9 and uses Bricolage's file, which the
 * display headings load anyway.
 *
 * A face added with document.fonts.add() comes after the CSS faces, so the browser tries it first
 * for the ₹ sign. It's loaded straight away (30 KB): Safari's document.fonts.load() ignores faces
 * added this way, and ₹ is on nearly every page, so waiting would flash the fallback glyph first.
 * The canvas bill image uses it too.
 */
import bricolageLatinExt from '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-ext-opsz-normal.woff2?url';

export function addRupeeGlyph(): void {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  const face = new FontFace(
    'Instrument Sans Variable',
    `url(${bricolageLatinExt}) format('woff2-variations'), url(${bricolageLatinExt}) format('woff2')`,
    { unicodeRange: 'U+20B9', weight: '400 700', style: 'normal', display: 'swap' },
  );
  document.fonts.add(face);
  face.load().catch(() => undefined);
}
