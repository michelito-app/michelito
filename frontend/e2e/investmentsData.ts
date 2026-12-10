// A made-up `GET /api/investments` for the calm Investments spec and its screenshots: an RD$
// certificate, a business that returned part of its capital, a US$ fund converted at January's
// rate and one with no rate at all, a closed loan and a written-off one. Nothing here is real.
import type { Investment, InvestmentEntry, InvestmentList } from '../src/lib/api'
import type { Page } from './fixtures'

function contribution(fingerprint: string, day: string, cents: number, currency = 'DOP'): InvestmentEntry {
  return {
    fingerprint,
    day,
    merchant: 'TRANSF FICTICIA', // spanish-data
    description: 'TRANSF FICTICIA A INVERSION', // spanish-data
    account_label: 'FICTICIO Ahorro ···888', // spanish-data
    role: 'contribution',
    amount_cents: cents,
    currency,
    capital_cents: 0,
    return_cents: 0,
    excess_cents: 0,
    counted: true,
  }
}

function investment(fields: Partial<Investment> & Pick<Investment, 'id' | 'title'>): Investment {
  const fingerprint = `made-up-${fields.title.toLowerCase().split(' ')[0]}-${fields.id}`
  return {
    name: fields.title,
    with_whom: '',
    status: 'active',
    currency: 'DOP',
    first_fingerprint: fingerprint,
    pending_cents: 0,
    written_off: false,
    first_day: '2025-03-04',
    last_activity: '2026-02-11',
    last_credit: null,
    contributed_cents: 0,
    capital_returned_cents: 0,
    returns_cents: 0,
    excess_cents: 0,
    annual_rate: null,
    pending_dop_cents: 0,
    unconverted_count: 0,
    entries: [contribution(fingerprint, fields.first_day ?? '2025-03-04', fields.contributed_cents ?? 0, fields.currency)],
    ...fields,
  }
}

export const MADE_UP_INVESTMENTS: InvestmentList = {
  pending_dop_cents: 65_000_000,
  returns_year_dop_cents: 4_860_000,
  year: 2026,
  active_count: 4,
  unconverted: { pending_usd_cents: 80_000, returns_usd_cents: 0 },
  rate: { value: '60.00', month_used: '2026-01', source: 'made-up' },
  investments: [
    investment({
      id: 1,
      title: 'Certificado Ficticio', // spanish-data
      with_whom: 'Banco Inventado', // spanish-data
      pending_cents: 40_000_000,
      pending_dop_cents: 40_000_000,
      contributed_cents: 40_000_000,
      returns_cents: 2_850_000,
      annual_rate: 0.095,
      last_credit: '2026-02-11',
    }),
    investment({
      id: 5,
      title: 'Préstamo a Marta', // spanish-data
      with_whom: 'Marta', // spanish-data
      status: 'closed',
      first_day: '2025-06-10',
      contributed_cents: 3_000_000,
      capital_returned_cents: 3_000_000,
      returns_cents: 150_000,
      annual_rate: 0.071,
      last_credit: '2026-02-15',
    }),
    investment({
      id: 2,
      title: 'Negocio de Luis', // spanish-data
      with_whom: 'Luis',
      first_day: '2025-05-20',
      pending_cents: 16_000_000,
      pending_dop_cents: 16_000_000,
      contributed_cents: 20_000_000,
      capital_returned_cents: 4_000_000,
      returns_cents: 1_440_000,
      annual_rate: 0.12,
      last_credit: '2026-02-01',
    }),
    investment({
      id: 3,
      title: 'Fondo en dólares', // spanish-data
      with_whom: 'Puesto Ficticio', // spanish-data
      currency: 'USD',
      first_day: '2025-08-01',
      pending_cents: 150_000,
      pending_dop_cents: 9_000_000,
      contributed_cents: 150_000,
      returns_cents: 9_500,
      annual_rate: 0.063,
      last_credit: '2026-01-28',
    }),
    investment({
      id: 4,
      title: 'Fondo sin tasa', // spanish-data
      with_whom: 'Corredor Ficticio', // spanish-data
      currency: 'USD',
      first_day: '2026-01-15',
      pending_cents: 80_000,
      pending_dop_cents: null,
      contributed_cents: 80_000,
      unconverted_count: 1,
    }),
    investment({
      id: 6,
      title: 'Cripto Ficticia', // spanish-data
      status: 'written_off',
      written_off: true,
      first_day: '2025-04-02',
      pending_cents: 2_500_000,
      pending_dop_cents: 2_500_000,
      contributed_cents: 2_500_000,
    }),
  ],
}

/** Answers `GET /api/investments` (with or without the accounts) with `list`. */
export async function routeInvestments(page: Page, list: InvestmentList): Promise<void> {
  await page.route(
    (url) => url.pathname === '/api/investments',
    (route) => route.fulfill({ json: list }),
  )
}
