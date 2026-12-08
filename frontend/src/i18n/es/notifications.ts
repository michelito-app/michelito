// Spanish UI text: notifications in Settings and the page an email link opens. Keys start with
// "notifications.".
import type { Catalog } from '../index'

export const notifications = {
  'notifications.title': 'Avisos',
  'notifications.lead':
    'En la mañana y solo cuando hay algo nuevo: como máximo un correo al día y un aviso de cada tipo. Nunca traen montos ni nombres de comercios: eso lo ves aquí, después de entrar.',
  'notifications.channels.title': 'Dónde te avisamos',
  'notifications.channels.email.title': 'Correo',
  'notifications.channels.email.hint': 'Un solo correo con todo lo del día.',
  'notifications.channels.install.title': 'Michelito como app',
  'notifications.channels.install.hint': 'Instálalo en este dispositivo: se abre desde su ícono, a pantalla completa.',
  'notifications.channels.install.action': 'Instalar Michelito',
  'notifications.channels.install.done': 'Instalado. Ábrelo desde su ícono.',
  'notifications.channels.install.installed':
    'Ya está instalado en este teléfono: ábrelo desde su ícono en la pantalla de inicio o en tus apps.',
  'notifications.channels.install.manual':
    'En Chrome, toca el menú ⋮ y elige «Agregar a la pantalla principal» o «Instalar app». Si ahí dice «Abrir en Michelito», ya está instalado. Si no aparece ninguna de las dos, revisa en los ajustes del teléfono los permisos de Chrome (Apps → Chrome): necesita poder agregar accesos directos a la pantalla de inicio.',
  'notifications.channels.device.title': 'Avisos en este dispositivo',
  'notifications.channels.device.hint': 'Avisos en la pantalla de este teléfono o computadora, además del correo.',
  'notifications.channels.device.on': 'Activados: los avisos llegan a este dispositivo.',
  'notifications.channels.device.enable': 'Activar en este dispositivo',
  'notifications.channels.device.enabled': 'Listo: los avisos llegarán aquí.',
  'notifications.channels.device.disable': 'Desactivar',
  'notifications.channels.device.disabled': 'Este dispositivo ya no recibe avisos.',
  'notifications.channels.device.test': 'Enviar aviso de prueba',
  'notifications.channels.device.testSent': 'Enviado. Debería aparecer en unos segundos.',
  'notifications.channels.device.blocked':
    'Bloqueaste los avisos de Michelito en este navegador. Para recibirlos, permítelos en los ajustes del navegador y vuelve aquí.',
  'notifications.channels.device.unsupported': 'Este navegador no puede recibir avisos.',
  'notifications.channels.device.noWorker':
    'Este navegador no terminó de preparar Michelito para recibir avisos. Recarga la página y vuelve a intentarlo.',
  'notifications.channels.device.install':
    'En iPhone y iPad los avisos llegan solo si Michelito está en la pantalla de inicio. Abre Compartir (en Safari, desde el botón de menú junto a la dirección, «☰» o «···» según la versión; en Chrome, en el menú), elige «Agregar a inicio» (si no aparece, búscalo en «Ver más»), abre Michelito desde ese ícono y vuelve a esta página.',
  'notifications.kinds.title': 'Qué te avisamos',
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
