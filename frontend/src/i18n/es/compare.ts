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
} as const satisfies Catalog
