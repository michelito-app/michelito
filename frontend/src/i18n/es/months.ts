// Spanish UI text: months. Keys start with "months.".
import type { Catalog } from '../index'

export const months = {
  'months.longDay': '{day} de {month}',
  'months.backTo': 'Volver a {month}',
  'months.headerScope': 'Movimientos del 1 al {last} de {month} en {scope} · montos en RD$',
  'months.pick': 'Elegir mes',
  // The calm header's month pill, for screen readers: the month shown and what the pill does.
  'months.chipLabel': '{month}: elegir otro mes',
  'months.steps.older': 'Mes anterior',
  'months.steps.newer': 'Mes siguiente',
  'months.previousYear': 'Año anterior',
  'months.nextYear': 'Año siguiente',
  'months.currentCell': '{month} (mes en curso)',
} as const satisfies Catalog
