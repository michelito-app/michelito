"""Spanish text of transfer vouchers: the default counterparty, API errors and the change log's
line for a voucher row."""

MESSAGES: dict[str, str] = {
    "web.vouchers.sent": "Transferencia enviada",
    "web.vouchers.received": "Transferencia recibida",
    "web.vouchers.unknown": "No es una transferencia anotada por ti.",
    # One message per `vouchers.VoucherError` code.
    "web.vouchers.mode": "Elige si la enviaste, la recibiste o es entre tus cuentas.",
    "web.vouchers.account": "Elige una de tus cuentas de banco (ahorro o corriente).",
    "web.vouchers.currency": "Esa cuenta no maneja esa moneda.",
    "web.vouchers.amount": "Escribe un monto mayor que cero.",
    "web.vouchers.day": "La fecha tiene que ser de los últimos {days} días, y no futura.",
    "web.vouchers.counterparty": "El nombre tiene más de {max} letras.",
    "web.vouchers.reference": "La referencia tiene más de {max} caracteres.",
    "web.vouchers.note": "La nota tiene más de {max} letras.",
    "web.vouchers.category": "Esa categoría no sirve para esta transferencia.",
    "web.vouchers.group": "Para anotarla en un grupo elige la persona, y no una categoría.",
    "web.vouchers.group_needs_person": "Elige la persona del grupo.",
    "web.vouchers.group_unknown": "Ese grupo o esa persona ya no está.",
    "web.vouchers.same_account": "Elige dos cuentas distintas.",
    "web.vouchers.pair_currency": "Las dos cuentas tienen que tener la misma moneda.",
    "web.vouchers.to_account": "La cuenta de destino solo va entre tus propias cuentas.",
    "web.vouchers.own_person": (
        "Una transferencia entre tus cuentas no va a un grupo ni a una persona."
    ),
    # One message per `vouchers.Conflict` code.
    "web.vouchers.duplicate_reference": "Ya anotaste esa referencia en esta cuenta.",
    "web.vouchers.in_statement": "Tu estado ya la trae: edítala ahí.",
    "web.vouchers.confirmed": (
        "Ya se confirmó con tu estado: el monto y la fecha son los del banco."
    ),
    "web.vouchers.not_confirmed": "Este movimiento no está confirmado.",
    "web.vouchers.linked": "Quítala del grupo o del vínculo primero.",
    # The change log's line for a voucher (`changelog_rules._row_text`).
    "analysis.changelog_rules.voucher": "{merchant}: {amount} el {day}",
}
