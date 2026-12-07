// Spanish UI text: comparing two amounts (delta chips and variance rows). Keys start with
// "compare.".
import type { Catalog } from '../index'

export const compare = {
  'compare.delta.less': '{amount} menos',
  'compare.delta.more': '{amount} más',
  'compare.delta.same': 'Casi igual',
  'compare.delta.percent': '{percent} %',
  'compare.row.amounts': '{current} · antes {previous}',
  'compare.row.label': '{label}: {delta}. Ahora {current}, antes {previous}.',
  // Against the average of several months and against the same month a year earlier.
  'compare.row.amountsAverage': '{current} · promedio {previous}',
  'compare.row.labelAverage': '{label}: {delta}. Ahora {current}, promedio {previous}.',
  'compare.row.amountsYear': '{current} · en {year} {previous}',
  'compare.row.labelYear': '{label}: {delta}. Ahora {current}, en {year} {previous}.',
  'compare.row.reference': '{reference}: {amount}',
  // The Summary's rows: the line under the name and the whole row read aloud.
  'compare.row.referenceLabel': '{label}: {delta}. Ahora {current}. {reference}: {previous}.',
  // What a category's spending is compared with (the line under its name).
  'compare.reference.before': 'Antes',
  'compare.reference.habitual': 'Lo habitual',
  'compare.reference.toDate': 'A esta fecha en {month}',
  'compare.reference.month': 'En {month}',
  // The categories card: this month against the reference, per category.
  'compare.bars.label': '{label}: {amount} este mes. {delta}. {reference}: {usual}.',
  'compare.bars.only': '{label}: {amount} este mes.',
} as const satisfies Catalog
