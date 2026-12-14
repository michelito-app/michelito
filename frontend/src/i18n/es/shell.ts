// Spanish UI text: shell. Keys start with "shell.".
import type { Catalog } from '../index'

export const shell = {
  'shell.notFound': 'Página no encontrada',
  // A screen that threw while rendering (the rest of the app keeps working).
  'shell.crash.title': 'Esta pantalla falló',
  'shell.crash.body':
    'Es un error de Michelito, no de tus datos: nada se perdió. Recarga para intentarlo de nuevo o ve a otra sección.',
  'shell.crash.reload': 'Recargar',
  'shell.crash.detail': 'Detalle técnico',
  'shell.publicDemo': 'Demo pública',
  'shell.localOnly': 'Solo en esta máquina',
  'shell.theme.label': 'Tema',
  'shell.theme.system': 'Automático',
  'shell.theme.light': 'Claro',
  'shell.theme.dark': 'Oscuro',

  // Main menu.
  // The calm header's round add button (each screen says what it adds).
  'shell.add': 'Agregar',
  'shell.nav.label': 'Principal',
  'shell.nav.summary': 'Resumen',
  'shell.nav.budget': 'Presupuesto',
  'shell.nav.transactions': 'Movimientos',
  'shell.nav.review': 'Revisar',
  'shell.nav.reviewCount': { one: '{count} por revisar', other: '{count} por revisar' },
  'shell.nav.pending': 'Pendientes',
  'shell.nav.shared': 'Compartidos',
  'shell.nav.investments': 'Inversiones',
  'shell.nav.recurring': 'Recurrentes',
  'shell.nav.installments': 'Deudas',
  'shell.nav.reports': 'Reportes',
  'shell.nav.accounts': 'Cuentas',
  'shell.nav.categories': 'Categorías',
  'shell.nav.log': 'Bitácora',
  'shell.nav.import': 'Importar',
  // Phone: the bottom bar's last button and the sheet it opens.
  'shell.nav.more': 'Más',
  'shell.nav.moreTitle': 'Más secciones',
  // The two groups of the sidebar's second half and of the «More» sheet.
  'shell.nav.groupMoney': 'Tu dinero',
  'shell.nav.groupData': 'Ajustes y datos',

  // Account picker.
  'shell.accounts.pick': 'Elegir cuentas ({label})',
  'shell.accounts.title': 'Cuentas',
  'shell.accounts.shortcuts': 'Atajos',
  'shell.accounts.all': 'Todas',
  'shell.accounts.cardsOnly': 'Solo tarjetas',
  'shell.accounts.banksOnly': 'Solo cuentas bancarias',
  'shell.accounts.buttonAll': 'Cuentas: Todas',
  // `count` of `total` accounts selected (no plural form: "Cuentas: 1 de 3").
  'shell.accounts.buttonSome': 'Cuentas: {count} de {total}',
  'shell.accounts.scopeSome': '{count} de {total} cuentas',
  'shell.accounts.lastHint': 'Siempre queda al menos una cuenta',
} as const satisfies Catalog
