import { describe, expect, it } from 'vitest'
import { displayName } from './displayName'

describe('displayName', () => {
  it('turns a bank name in capitals into title case', () => {
    expect(displayName('SUPERMERCADO NACIONAL')).toBe('Supermercado Nacional') // spanish-data
    expect(displayName('FARMACIA LOS HIDALGOS')).toBe('Farmacia los Hidalgos') // spanish-data
  })

  it('keeps accents and the first connector capitalized', () => {
    expect(displayName('LA SIRENA DE LA ÑAPA')).toBe('La Sirena de la Ñapa') // spanish-data
    expect(displayName('CAFÉ Y PAN')).toBe('Café y Pan') // spanish-data
  })

  it('keeps acronyms, codes and words with digits as they came', () => {
    expect(displayName('PAGO BHD SRL')).toBe('Pago BHD SRL') // spanish-data
    expect(displayName('UBER *TRIP 4X2')).toBe('Uber *Trip 4X2') // spanish-data
    expect(displayName('TIENDA S.R.L.')).toBe('Tienda S.R.L.') // spanish-data
  })

  it('leaves names that already have lower case untouched', () => {
    expect(displayName('Netflix.com')).toBe('Netflix.com') // spanish-data
    expect(displayName('iCloud STORAGE')).toBe('iCloud STORAGE') // spanish-data
  })

  it('leaves text without letters as it is', () => {
    expect(displayName('')).toBe('') // spanish-data
    expect(displayName('1234 *')).toBe('1234 *') // spanish-data
  })
})
