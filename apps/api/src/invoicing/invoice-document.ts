import type {
  GlobalPeriod,
  InvoiceIssuer,
  InvoiceReceiver,
  PaymentForm,
} from '@mesa-norte/contracts';
import { addDays } from '@mesa-norte/contracts';

export interface InvoiceLine {
  /** Importe con IVA */
  totalCents: number;
  /** Folio del ticket, en la factura global */
  ticket?: string;
}

const six = (value: number) => Math.round(value * 1e6) / 1e6;
const cents = (value: number) => Math.round(six(value) * 100);

/** El precio del menú ya incluye IVA. Seis decimales evitan descuadres de un centavo ante el SAT */
function priced(line: InvoiceLine, vatPercent: number) {
  const total = line.totalCents / 100;
  const base = six(total / (1 + vatPercent / 100));
  return { base, vat: six((base * vatPercent) / 100), total };
}

export function invoiceAmounts(lines: readonly InvoiceLine[], vatPercent: number) {
  const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
  const subtotalCents = cents(lines.reduce((sum, l) => sum + priced(l, vatPercent).base, 0));
  return { subtotalCents, vatCents: totalCents - subtotalCents, totalCents };
}

/** Cuerpo de `POST /api-lite/4/cfdis` */
export function buildInvoiceDocument(input: {
  folio: string;
  /** Hora local de expedición, YYYY-MM-DDTHH:mm:ss */
  date: string;
  issuer: InvoiceIssuer;
  receiver: InvoiceReceiver;
  paymentForm: PaymentForm;
  lines: readonly InvoiceLine[];
  period?: { kind: GlobalPeriod; from: string } | null;
  replacesUuid?: string | null;
}): Record<string, unknown> {
  const { issuer, receiver, period } = input;
  return {
    NameId: 1,
    Currency: 'MXN',
    Folio: input.folio,
    ...(issuer.series ? { Serie: issuer.series } : {}),
    CfdiType: 'I',
    PaymentForm: input.paymentForm,
    PaymentMethod: 'PUE',
    ExpeditionPlace: issuer.zip,
    Date: input.date,
    Exportation: '01',
    ...(period
      ? {
          GlobalInformation: {
            Periodicity: { dia: '01', semana: '02', quincena: '03', mes: '04' }[period.kind],
            Months: period.from.slice(5, 7),
            Year: period.from.slice(0, 4),
          },
        }
      : {}),
    ...(input.replacesUuid
      ? { Relations: { Type: '04', Cfdis: [{ Uuid: input.replacesUuid }] } }
      : {}),
    Issuer: { Rfc: issuer.rfc, Name: issuer.legalName, FiscalRegime: issuer.regime },
    Receiver: {
      Rfc: receiver.rfc,
      Name: receiver.name,
      CfdiUse: receiver.use,
      FiscalRegime: receiver.regime,
      TaxZipCode: receiver.zip,
    },
    Items: input.lines.map((line) => {
      const { base, vat, total } = priced(line, issuer.vatPercent);
      return {
        ...(line.ticket
          ? {
              ProductCode: '01010101',
              IdentificationNumber: line.ticket,
              Description: 'Venta',
              Unit: 'Actividad',
              UnitCode: 'ACT',
            }
          : {
              ProductCode: '90101501',
              Description: 'Consumo de alimentos y bebidas',
              Unit: 'Servicio',
              UnitCode: 'E48',
            }),
        UnitPrice: base,
        Quantity: 1,
        Subtotal: base,
        TaxObject: '02',
        Taxes: [
          { Total: vat, Name: 'IVA', Base: base, Rate: issuer.vatPercent / 100, IsRetention: false },
        ],
        Total: total,
      };
    }),
  };
}

/** Días que cubre la factura global. La semana no cruza de mes: el SAT pide indicar uno solo */
export function globalRange(kind: GlobalPeriod, date: string): { from: string; to: string } {
  const month = date.slice(0, 8);
  const first = `${month}01`;
  const last = addDays(`${addDays(first, 31).slice(0, 8)}01`, -1);
  if (kind === 'dia') return { from: date, to: date };
  if (kind === 'mes') return { from: first, to: last };
  if (kind === 'quincena') {
    return date <= `${month}15` ? { from: first, to: `${month}15` } : { from: `${month}16`, to: last };
  }
  const sinceMonday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(date, -sinceMonday);
  const sunday = addDays(monday, 6);
  return { from: monday < first ? first : monday, to: sunday > last ? last : sunday };
}

/** Hora local en el formato que pide el SAT */
export function localDateTime(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    dateStyle: 'short',
    timeStyle: 'medium',
  })
    .format(now)
    .replace(' ', 'T');
}
