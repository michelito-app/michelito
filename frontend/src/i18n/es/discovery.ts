// Spanish UI text: feature discovery (the Summary's Discover card and each section's intro).
// Keys start with "discovery.".
import type { Catalog } from '../index'

export const discovery = {
  // The Discover card: «DESCUBRE · <feature>», one fact from the person's data, one line on
  // what the feature does, the go button and «No me interesa».
  'discovery.card.label': 'Descubre: {feature}',
  'discovery.card.kicker': 'Descubre · {feature}',
  'discovery.card.no': 'No me interesa',
  'discovery.card.failed': 'No se pudo guardar. Inténtalo otra vez.',
  'discovery.installments.feature': 'Cuotas',
  'discovery.installments.fact': {
    one: '{count} cargo de tu tarjeta parece una cuota: {amount}.',
    other: '{count} cargos de tu tarjeta parecen cuotas: {amount} en total.',
  },
  'discovery.installments.idea': 'Michelito sigue cada plan con tus estados y te dice cuándo termina.',
  'discovery.installments.go': 'Ver mis cuotas',
  'discovery.recurring.feature': 'Pagos fijos',
  'discovery.recurring.fact': {
    one: 'Tienes {count} pago que se repite: {amount} al mes.',
    other: 'Tienes {count} pagos que se repiten: {amount} al mes.',
  },
  'discovery.recurring.idea': 'Mira cuánto se va solo en fijos y cuándo toca cada uno.',
  'discovery.recurring.go': 'Ver mis fijos',
  'discovery.shared.feature': 'Compartir',
  'discovery.shared.fact': {
    one: '{count} gasto parece compartido: {amount}.',
    other: '{count} gastos parecen compartidos: {amount} en total.',
  },
  'discovery.shared.idea': 'Anota cuánto le toca a cada quien y Michelito lleva quién te debe.',
  'discovery.shared.go': 'Ver el gasto',
  'discovery.one_off.feature': 'Gasto único',
  'discovery.one_off.fact': {
    one: 'Un gasto de {amount} se sale de lo normal.',
    other: '{count} gastos por {amount} se salen de lo normal.',
  },
  'discovery.one_off.idea': 'Márcalo como gasto único y la comparación de tu mes no se tuerce.',
  'discovery.one_off.go': 'Ver el gasto',
  'discovery.investments.feature': 'Inversiones',
  'discovery.investments.fact': {
    one: 'Una transferencia de {amount} podría ser una inversión.',
    other: '{count} transferencias por {amount} podrían ser inversiones.',
  },
  'discovery.investments.idea': 'Si lo son, no cuentan como gasto: tu dinero cambió de lugar, no se fue.',
  'discovery.investments.go': 'Ver la transferencia',
  'discovery.reserves.feature': 'Reservas',
  'discovery.reserves.fact': {
    one: 'Un pago de {amount} llega una vez al año.',
    other: '{count} pagos por {amount} llegan una vez al año.',
  },
  'discovery.reserves.idea': 'Aparta un poco cada mes y ese pago no te toma por sorpresa.',
  'discovery.reserves.go': 'Ver reservas',
  'discovery.budget.feature': 'Presupuesto',
  'discovery.budget.fact': {
    one: 'Ya tienes {count} mes de datos.',
    other: 'Ya tienes {count} meses de datos.',
  },
  'discovery.budget.idea': 'Ponle un tope a lo que más gastas y mira a tiempo si te pasas.',
  'discovery.budget.go': 'Armar mi presupuesto',
  // Each section's intro: on the first visit a panel on top (closed with «Entendido»), then a
  // «?» beside the title opens it again (a bottom sheet on phones, in place on a computer).
  'discovery.intro.ok': 'Entendido',
  'discovery.intro.close': 'Cerrar',
  'discovery.intro.help': 'Qué es {section}',
  'discovery.intro.label': 'Sobre {section}',
  'discovery.intro.summary.title': 'Resumen',
  'discovery.intro.summary.body':
    'Tu mes contra el anterior, lo que viene y lo que te toca. Solo entran los estados que cuadran al centavo con el banco: uno que no cuadra no se guarda.',
  'discovery.intro.summary.example':
    'Ejemplo: si un estado dice RD$ 52,300 y sus movimientos suman RD$ 52,290, Michelito no lo guarda y te dice qué falta.',
  'discovery.intro.transactions.title': 'Movimientos',
  'discovery.intro.transactions.body':
    'Cada compra, pago y depósito de tus estados. Corrige la categoría de uno o haz una regla para todo un comercio.',
  'discovery.intro.transactions.example':
    'Ejemplo: pasa un cargo del colmado a Comida y elige si vale para todos los suyos. Cada cambio queda en la bitácora y se puede deshacer.',
  'discovery.intro.accounts.title': 'Cuentas',
  'discovery.intro.accounts.body':
    'Tus cuentas y tarjetas, con lo que dice su último estado. Una tarjeta es una sola cuenta aunque cambie el plástico.',
  'discovery.intro.accounts.example':
    'Ejemplo: si el banco te manda la VISA nueva con otros cuatro dígitos, sus cargos siguen en la misma cuenta.',
  'discovery.intro.budget.title': 'Presupuesto',
  'discovery.intro.budget.body':
    'Topes para lo que más gastas y reservas para lo que no es de cada mes. Una reserva no mueve dinero: cuenta un poco de cada mes para lo que viene.',
  'discovery.intro.budget.example':
    'Ejemplo: un seguro de RD$ 24,000 al año es una reserva de RD$ 2,000 al mes; cuando llega el cargo, sale de ahí y no tuerce tu mes.',
  'discovery.intro.categories.title': 'Categorías',
  'discovery.intro.categories.body':
    'Cómo se agrupan tus gastos. Una regla por comercio le pone la categoría sola a cada cargo nuevo.',
  'discovery.intro.categories.example':
    'Ejemplo: con una regla para el gimnasio, cada cargo nuevo suyo llega ya en Salud.',
  'discovery.intro.installments.title': 'Deudas',
  'discovery.intro.installments.body':
    'Tus préstamos y lo que te falta por pagar de cada compra a plazos, sacado de tus estados de tarjeta.',
  'discovery.intro.installments.example':
    'Ejemplo: una nevera en 12 cuotas va por la 4; te quedan 8 y Michelito te dice el mes en que termina.',
  'discovery.intro.investments.title': 'Inversiones',
  'discovery.intro.investments.body':
    'Lo que tienes invertido y lo que te rinde. Una transferencia a una inversión no es gasto: tu dinero cambia de lugar, no se va.',
  'discovery.intro.investments.example':
    'Ejemplo: si mandas RD$ 50,000 a un certificado, tu gasto del mes no sube y lo que tienes sigue igual.',
  'discovery.intro.log.title': 'Bitácora',
  'discovery.intro.log.body':
    'Cada cambio a tus datos queda aquí, con quién lo hizo: tú o Claude. Cualquiera se puede deshacer.',
  'discovery.intro.log.example':
    'Ejemplo: si cambiaste una categoría por error, la deshaces aquí y todo vuelve a como estaba.',
  'discovery.intro.pending.title': 'Pendientes',
  'discovery.intro.pending.body':
    'Lo que te deben y lo que debes por los gastos compartidos, persona por persona. Cuando alguien te paga, lo saldas aquí.',
  'discovery.intro.pending.example':
    'Ejemplo: si Ana te debe RD$ 2,000 de una cena y tú le debes RD$ 500 de un taxi, aquí ves que te debe RD$ 1,500.',
  'discovery.intro.recurring.title': 'Recurrentes',
  'discovery.intro.recurring.body':
    'Los cargos que se repiten: Michelito los encuentra cuando un comercio te cobra parecido cada mes o cada año. Sirven para ver cuánto se va solo y qué viene.',
  'discovery.intro.recurring.example':
    'Ejemplo: si el streaming te cobra el 12 de cada mes, aquí ves cuándo toca el próximo y si subió.',
  'discovery.intro.reports.title': 'Reportes',
  'discovery.intro.reports.body':
    'Tu dinero a lo largo de los meses: cuánto gastas por categoría, cuánto entra y cuánto tienes.',
  'discovery.intro.reports.example':
    'Ejemplo: compara lo que gastaste en comida este año contra el pasado, mes por mes.',
  'discovery.intro.shared.title': 'Compartidos',
  'discovery.intro.shared.body':
    'Gastos con otras personas, como en Splitwise: quién pagó, cuánto le toca a cada uno y quién le debe a quién.',
  'discovery.intro.shared.example':
    'Ejemplo: pagaste una cena de RD$ 6,000 entre tres; Michelito anota que cada uno te debe RD$ 2,000 hasta que te pague.',
  'discovery.intro.tags.title': 'Etiquetas',
  'discovery.intro.tags.body':
    'Una etiqueta junta movimientos de categorías distintas. Un movimiento tiene una sola categoría, pero puede llevar varias etiquetas.',
  'discovery.intro.tags.example':
    'Ejemplo: la etiqueta «Viaje a Samaná» junta hotel, gasolina y comida sin cambiarles la categoría.',
} as const satisfies Catalog
