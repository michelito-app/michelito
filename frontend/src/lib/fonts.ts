/** The faces the interface sets text in (the weights imported in main.tsx). */
const FACES = [
  '400 1em Barlow',
  '500 1em Barlow',
  '600 1em Barlow',
  '700 1em Barlow',
  '600 1em "Barlow Condensed"',
  '700 1em "Barlow Condensed"',
  '800 1em "Barlow Condensed"',
]

/** Asks for the type faces as soon as the interface starts. A loading screen is all skeletons,
 * with no text, so the browser would only fetch them once the data arrives; the text then shows
 * in the fallback face and reflows a moment later, and the screen jumps. A face that fails to
 * load is not an error: the text stays in the fallback face, which `font-display: swap` already
 * shows. */
export function requestFonts(fonts: Pick<FontFaceSet, 'load'> = document.fonts): void {
  for (const face of FACES) {
    fonts.load(face).catch(() => undefined)
  }
}
