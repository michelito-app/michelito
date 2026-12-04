// Spanish UI text: reports. Keys start with "reports.".
import type { Catalog } from '../index'

export const reports = {
  'reports.month.title': 'Detalle del mes',
  // lib/insights.ts
  'reports.insight.saved': 'Guardado el {day} de {year}',
  'reports.insight.edited': 'Editado el {day} de {year}',
  'reports.insight.stale': 'Los datos cambiaron desde este análisis',
  // lib/reports.ts
  'reports.cell.notCompared': 'Este mes no se compara',
  'reports.cell.habitual': 'Lo habitual: {habitual}',
  'reports.cell.higher': 'Lo habitual: {habitual} · más alto que lo habitual',
  'reports.cell.lower': 'Lo habitual: {habitual} · más bajo que lo habitual',
  // pages/ReportsPage.tsx
  'reports.page.title': 'Reportes',
  'reports.page.comparison': 'la comparación',
  'reports.page.empty': 'Todavía no hay meses para comparar.',
  // lib/reportTabs.ts, pages/ReportsPage.tsx
  'reports.tabs.label': 'Vistas de reportes',
  'reports.tabs.compare': 'Comparar',
  'reports.tabs.trends': 'Tendencias',
  'reports.tabs.breakdown': 'Desglose',
  'reports.tabs.worth': 'Patrimonio',
  'reports.period.label': 'Mes del reporte',
  // components/reports/ChangesTab.tsx
  'reports.changes.refLabel': 'Comparar con',
  'reports.changes.ref.previous': 'Mes anterior ({month})',
  'reports.changes.ref.average': 'Promedio de 3 meses',
  'reports.changes.ref.lastYear': 'Mismo mes del año pasado',
  'reports.changes.ref.other': 'Otro mes',
  'reports.changes.name.average': {
    one: 'su promedio de {count} mes',
    other: 'su promedio de {count} meses',
  },
  'reports.changes.name.none': 'ese período',
  'reports.changes.above': '{month} va por encima de {reference}',
  'reports.changes.below': '{month} va por debajo de {reference}',
  'reports.changes.same': '{month} va parecido a {reference}',
  'reports.changes.aboveWhole': '{month} cerró por encima de {reference}',
  'reports.changes.belowWhole': '{month} cerró por debajo de {reference}',
  'reports.changes.sameWhole': '{month} cerró parecido a {reference}',
  'reports.changes.toDay': 'Los dos hasta el día {day}, sin gastos únicos',
  'reports.changes.whole': 'Meses completos, sin gastos únicos',
  'reports.changes.basis': '{current} frente a {amount}',
  'reports.changes.withOneOffs': 'Con los gastos únicos, {month} suma {amount}.',
  'reports.changes.noReference': '{month} no tiene con qué compararse',
  'reports.changes.noReferenceNote':
    'No hay gastos registrados en ese período. Elige otra referencia en «Comparar con».',
  'reports.changes.notStarted': '{month} aún no tiene gastos',
  'reports.changes.notStartedNote': 'A esta fecha, la referencia llevaba {amount}.',
  'reports.changes.title': 'Qué cambió',
  'reports.changes.hint': 'El mayor cambio primero. Cada categoría abre sus transacciones del mes.',
  'reports.changes.amountsTitle': 'Gastos por categoría',
  'reports.changes.none': 'No hay gastos en ninguno de los dos períodos.',
  'reports.changes.steady': {
    one: '{count} categoría casi igual',
    other: '{count} categorías casi iguales',
  },
  'reports.changes.plainLabel': '{label}: {amount}',
  // components/reports/TrendsTab.tsx
  'reports.trends.showTable': 'Ver tabla de meses',
  'reports.trends.hideTable': 'Ocultar tabla de meses',
  // components/reports/BreakdownTab.tsx
  'reports.breakdown.analysis': 'Análisis de {label}',
  // components/reports/WorthTab.tsx
  'reports.worth.note': 'El patrimonio cuenta todas tus cuentas, sin importar el filtro ni el mes.',
  'reports.worth.accounts': 'Ver cuentas',
  // components/reports/CompareTable.tsx
  'reports.compare.title': 'Comparar meses',
  'reports.compare.from': 'Desde',
  'reports.compare.to': 'Hasta',
  'reports.compare.hint':
    'RD$ por mes. Destacado: se aparta de lo habitual de su fila más de 30 % y de RD$ 1,000 (terracota si subió, borde verde si bajó). Los meses en curso no se comparan.',
  'reports.compare.tableLabel': 'Tabla de meses (se desplaza a lo ancho)',
  'reports.compare.row': 'Fila',
  'reports.compare.incomeByCategory': 'Ingresos por categoría',
  'reports.compare.cellLabel': '{row}, {month}: RD$ {amount}. {title}',
  // components/reports/InsightsSection.tsx
  'reports.insights.title': 'Análisis',
  'reports.insights.hint':
    'Pídele a Claude Code «analiza febrero»: corre {analysis}, escribe el análisis y lo guarda con {save}. O usa «Copiar para Claude» y pega aquí la respuesta.',
  'reports.insights.loadWhat': 'los análisis',
  'reports.insights.savedLabel': 'Análisis guardados',
  'reports.insights.accounts': { one: ' · {count} cuenta', other: ' · {count} cuentas' },
  'reports.insights.editLabel': 'Análisis de {label} (Markdown)',
  'reports.insights.over': 'Sobran {count} caracteres',
  'reports.insights.left': 'Quedan {count} caracteres',
  'reports.insights.editAction': 'Editar el análisis de {label}',
  'reports.insights.edit': 'Editar',
  'reports.insights.confirmDelete': '¿Borrar el análisis?',
  'reports.insights.yesDelete': 'Sí, borrar',
  'reports.insights.deleteAction': 'Borrar el análisis de {label}',
  'reports.insights.delete': 'Borrar',
  'reports.insights.missingTitle': 'Meses sin análisis',
  'reports.insights.copyCommandLabel': 'Copiar comando para analizar {label}',
  'reports.insights.copyCommand': 'Copiar comando para analizar',
  // components/reports/ReviewHistory.tsx
  'reports.history.title': 'Para revisar: historial',
  'reports.history.show': 'Historial de los últimos 12 meses',
  'reports.history.subtitle': 'Últimos 12 meses · {pending} pendientes de {total}',
  'reports.history.filterLabel': 'Filtrar por tipo',
  'reports.history.all': 'Todos',
  'reports.history.loadWhat': 'el historial',
  'reports.history.empty': 'Nada para revisar en estos meses.',
} as const satisfies Catalog
