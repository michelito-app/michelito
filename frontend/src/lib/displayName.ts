// Names as a person writes them: banks send many merchants in capitals (critique F27).

const LOCALE = 'es-DO'
/** Short joining words that stay in lower case inside a name. */
const CONNECTORS = new Set(['a', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los', 'y']) // spanish-data
const VOWEL = /[aeiouáéíóúü]/i // spanish-data
const LETTER = /\p{L}/u

function titleWord(word: string, first: boolean): string {
  const lower = word.toLocaleLowerCase(LOCALE)
  if (!first && CONNECTORS.has(lower)) return lower
  // Codes and acronyms (digits, no vowel: "4X2", "BHD", "S.R.L.") stay as they came.
  if (/\d/.test(word) || !VOWEL.test(word)) return word
  const at = lower.search(LETTER)
  if (at < 0) return word
  return lower.slice(0, at) + lower.charAt(at).toLocaleUpperCase(LOCALE) + lower.slice(at + 1)
}

/** `raw` in title case when every letter in it is a capital ("SUPERMERCADO NACIONAL" →
 * "Supermercado Nacional"); a name with any lower-case letter is returned unchanged. */
export function displayName(raw: string): string {
  if (!LETTER.test(raw) || raw !== raw.toLocaleUpperCase(LOCALE)) return raw
  let first = true
  return raw
    .split(/(\s+)/)
    .map((part) => {
      if (!LETTER.test(part)) return part
      const word = titleWord(part, first)
      first = false
      return word
    })
    .join('')
}
