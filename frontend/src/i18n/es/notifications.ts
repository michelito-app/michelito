// Spanish UI text: notifications in Settings and the page an email link opens. Keys start with
// "notifications.".
import type { Catalog } from '../index'

export const notifications = {
  'notifications.title': 'Avisos',
  'notifications.lead':
    'Un correo en la mañana, como máximo uno al día y solo cuando hay algo nuevo. Nunca trae montos ni nombres de comercios: eso lo ves aquí, después de entrar.',
  'notifications.what': 'tus avisos',
  'notifications.kind.card_due.title': 'Pago de tarjeta',
  'notifications.kind.card_due.hint':
    'Cinco días antes y un día antes de la fecha límite. Si ya vemos tu pago o nos dices que pagaste, no insistimos.',
  'notifications.kind.statement.title': 'Estados de cuenta',
  'notifications.kind.statement.hint': 'Cuando llega un estado nuevo, o cuando uno no cuadra y necesita tu atención.',
  'notifications.kind.review.title': 'Cosas por revisar',
  'notifications.kind.review.hint': 'Cuando hay movimientos nuevos esperando en Revisar.',
  'notifications.kind.upcoming.title': 'Próximos pagos',
  'notifications.kind.upcoming.hint': 'Pagos recurrentes, cuotas y préstamos que caen en los próximos tres días.',
  'notifications.saved': 'Guardado.',
  'notifications.notice.title': 'Avisos de Michelito',
  'notifications.notice.checking': 'Revisando el enlace…',
  'notifications.notice.paidQuestion': '¿Ya pagaste la tarjeta de este aviso? No te la recordamos más hasta su próximo corte.',
  'notifications.notice.paidConfirm': 'Sí, ya pagué',
  'notifications.notice.paidDone': 'Listo: no te recordamos esa tarjeta hasta su próximo corte.',
  'notifications.notice.offQuestion': '¿Dejar de recibir avisos de «{kind}»?',
  'notifications.notice.offAllQuestion': '¿Dejar de recibir todos los avisos por correo?',
  'notifications.notice.offConfirm': 'Sí, dejar de recibirlos',
  'notifications.notice.offDone': 'Listo: ya no recibirás avisos de «{kind}».',
  'notifications.notice.offAllDone': 'Listo: ya no recibirás avisos por correo.',
  'notifications.notice.again': 'Puedes volver a activarlos cuando quieras en Ajustes.',
  'notifications.notice.invalid': 'Este enlace no es válido o ya venció. Puedes cambiar tus avisos en Ajustes.',
  'notifications.notice.cancel': 'No, dejarlo como está',
  'notifications.notice.continue': 'Ir a Michelito',
} as const satisfies Catalog
