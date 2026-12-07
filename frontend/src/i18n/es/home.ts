// Spanish UI text: the Summary's cards (home). Keys start with "home.".
import type { Catalog } from '../index'

export const home = {
  'home.cards.label': 'Resumen del mes',
  // What did not load (common.loadError: «No se pudo cargar {what}.»)
  'home.what.pace': 'la comparación del mes',
  'home.what.budget': 'el presupuesto',
  'home.what.review': 'lo que hay por revisar',
  'home.what.recurring': 'los recurrentes',
  'home.what.latest': 'los movimientos',
  'home.what.shared': 'los compartidos',
  'home.what.pending': 'los pendientes',
  // Coverage pill and sheet
  'home.coverage.inProgress': 'En curso · {closed} de {total} cuentas cerradas',
  'home.coverage.allClosed': { one: '{count} cuenta al día', other: '{count} cuentas al día' },
  'home.coverage.sheetTitle': 'Datos por cuenta',
  'home.coverage.sheetNote':
    'Lo que el banco aún no confirma viene de sus alertas y ya está contado.',
  // Month spending
  'home.spending.title': 'Gasto del mes',
  'home.spending.chart':
    'Gasto acumulado sin gastos únicos: {current} hasta el día {day}; el mes pasado a esta fecha, {previous}',
  'home.spending.chartWhole':
    'Gasto acumulado sin gastos únicos: {current} en el mes; el mes pasado entero, {previous}',
  'home.spending.oneOff': 'Gasto único: {merchant}, {amount}, {day}',
  'home.spending.total': 'en total este mes',
  'home.spending.totalWhole': 'en total en el mes',
  'home.spending.legendPrevious': '{previous}: cerró en {amount}',
  'home.spending.legendOneOff': 'Gasto único',
  'home.spending.provisional': '{amount} por confirmar con el banco',
  // The month's route (the cumulative curve): today's plate and the difference at today
  'home.route.today': 'Hoy',
  'home.route.diff': '{amount} vs. {previous}',
  // The destination band: the verdict in big letters, against last month to the same day
  'home.band.above': 'Vas {amount} arriba',
  'home.band.below': 'Vas {amount} abajo',
  'home.band.same': 'Vas parejo',
  'home.band.aboveWhole': 'Cerraste {amount} arriba',
  'home.band.belowWhole': 'Cerraste {amount} abajo',
  'home.band.sameWhole': 'Cerraste parejo',
  // The line under it: by how much, against what and mainly because of which category
  'home.band.more': '{amount} más que {reference}',
  'home.band.less': '{amount} menos que {reference}',
  'home.band.even': 'Lo mismo que {reference}',
  'home.band.almost': '{line}, casi igual',
  'home.band.driver': '{line} · sobre todo {category}',
  'home.band.reference': '{previous} al día {day}',
  'home.band.referenceWhole': 'todo {previous}',
  'home.band.referenceShorter': 'todo {previous}, que solo tiene {days} días',
  // The verdict: this month against last month up to the same day, without one-offs
  'home.verdict.below': '{month} va por debajo de {previous}',
  'home.verdict.same': '{month} va parecido a {previous}',
  'home.verdict.above': '{month} va por encima de {previous}',
  'home.verdict.belowWhole': '{month} cerró por debajo de {previous}',
  'home.verdict.sameWhole': '{month} cerró parecido a {previous}',
  'home.verdict.aboveWhole': '{month} cerró por encima de {previous}',
  'home.verdict.first': '{month} es tu primer mes',
  'home.verdict.firstNote': 'Aún no hay un mes anterior con qué comparar.',
  'home.verdict.notStarted': '{month} aún no tiene gastos',
  'home.verdict.notStartedNote': '{previous} llevaba {amount} a esta fecha.',
  'home.verdict.early': 'El mes apenas empieza: la comparación todavía dice poco.',
  'home.verdict.against': 'frente a {previous} al día {day}',
  'home.verdict.againstWhole': 'frente a todo {previous}',
  'home.verdict.againstShorter': 'frente a todo {previous}, que solo tiene {days} días',
  'home.verdict.basis': 'Sin gastos únicos: {current} frente a {amount} de {previous}.',
  'home.verdict.average': 'Promedio de los {count} meses anteriores a esta fecha: {amount}',
  'home.verdict.averageWhole': 'Promedio de los {count} meses anteriores: {amount}',
  'home.verdict.oneOffs': {
    one: 'Aparte, {count} gasto único por {amount}: no entra en la comparación.',
    other: 'Aparte, {count} gastos únicos por {amount}: no entran en la comparación.',
  },
  // What changed most (categories against last month to the same day)
  'home.movers.title': 'Lo que más cambió frente a {previous}',
  'home.movers.all': 'Ver reportes',
  // Flow
  'home.flow.title': 'Flujo',
  'home.flow.in': 'Entró',
  'home.flow.out': 'Salió',
  'home.flow.kept': 'Te quedó',
  'home.flow.overspent': 'Salió más de lo que entró',
  // Flow, a month in progress before its income (no leftover yet)
  'home.flow.inSoFar': 'Ha entrado',
  'home.flow.outSoFar': 'Ha salido',
  'home.flow.expected': 'Ingreso esperado',
  'home.flow.expectedAmount': '~{amount}',
  'home.flow.noIncomeYet': 'Aún no entra el ingreso del mes',
  'home.flow.keptLater': 'Lo que te quedó se ve cuando entre el resto del ingreso',
  'home.flow.waitingLabel': 'Flujo: ha entrado {in}, ha salido {out}',
  // Budget
  'home.budget.title': 'Presupuesto',
  'home.budget.line': '{spent} de {cap}',
  'home.budget.over': 'Pasado por {amount}',
  'home.budget.noCaps': 'Ninguna categoría con tope todavía',
  // To review
  'home.review.title': 'Para revisar',
  'home.review.count': { one: '{count} por revisar', other: '{count} por revisar' },
  'home.review.none': 'Nada por revisar este mes',
  'home.review.more': { one: 'y {count} más', other: 'y {count} más' },
  'home.review.proposals': { one: '{count} propuesta de la IA', other: '{count} propuestas de la IA' },
  // Upcoming
  'home.upcoming.title': 'Próximos',
  'home.upcoming.none': 'Nada vence en los próximos 7 días',
  'home.upcoming.alerts': { one: '{count} aviso en Recurrentes', other: '{count} avisos en Recurrentes' },
  'home.upcoming.today': 'hoy',
  'home.upcoming.tomorrow': 'mañana',
  'home.upcoming.inDays': { one: 'en {count} día', other: 'en {count} días' },
  // Latest transactions
  'home.latest.title': 'Últimos movimientos',
  'home.latest.none': 'Sin movimientos este mes',
  // Shared
  'home.shared.title': 'Compartidos',
  'home.shared.owedToMe': 'Te deben',
  'home.shared.iOwe': 'Debes',
  'home.shared.settled': 'Todo saldado',
  'home.shared.pending': 'Pendientes con cambios incluidos: te deben {owed} · debes {owe}',
  'home.shared.pendingLink': 'Ver todo lo pendiente, con cambios de moneda',
  // Categories
  'home.categories.title': 'Categorías',
  'home.categories.others': 'Otras',
  'home.categories.none': 'Sin gastos este mes',
  'home.categories.percent': '{percent} %',
  'home.categories.slice': '{category}: {amount}',
  // Invitations
  'home.invite.budget.text': 'Pon un tope a tus 3 categorías más grandes',
  'home.invite.budget.action': 'Proponer presupuesto',
  'home.invite.recurring.text': 'Marca tus pagos fijos para verlos venir',
  'home.invite.recurring.action': 'Ver recurrentes',
  'home.invite.shared.text': '¿Divides gastos con alguien?',
  'home.invite.shared.action': 'Crear grupo',
  'home.invite.dismiss': 'Descartar: {text}',
  // The review list (the "To review" card's destination)
  'home.reviewPage.title': 'Para revisar',
} as const satisfies Catalog
