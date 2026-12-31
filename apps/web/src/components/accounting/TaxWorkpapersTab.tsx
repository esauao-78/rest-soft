'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type TaxObligationsOverviewResponse,
  type TaxWorkpaperRecord,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';
import { BUTTON, Badge, Facts, Field, FilterSelect, INPUT, Notice } from '@/components/suite/kit';
import { currentMonth, monthLabel, recentMonths } from './months';

interface Props {
  entityRfc: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const REGIMES = [
  ['601', 'General de personas morales'],
  ['612', 'Personas físicas con actividad empresarial'],
  ['621', 'Incorporación fiscal'],
  ['626', 'Simplificado de confianza (RESICO)'],
] as const;

const STATUS: Record<TaxWorkpaperRecord['status'], { text: string; tone: 'ok' | 'warn' | 'error' }> = {
  borrador: { text: 'Por revisar', tone: 'warn' },
  aprobado_contador: { text: 'Aprobado', tone: 'ok' },
  bloqueado_regla_faltante: { text: 'Faltan datos fiscales', tone: 'error' },
};

export function TaxWorkpapersTab({ entityRfc, onNotice, onError }: Props) {
  const [data, setData] = useState<TaxObligationsOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [regime, setRegime] = useState('601');
  const [stateCode, setStateCode] = useState('SIN');
  const [isnPct, setIsnPct] = useState('3');
  const [month, setMonth] = useState(currentMonth);

  const refresh = useCallback(async () => {
    try {
      setData(await apiClient.getTaxObligationsOverview(entityRfc));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar los impuestos.');
    }
  }, [entityRfc, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      onNotice(await work());
      await refresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-4">
      <Notice kind="warn">
        Son cálculos de apoyo para tu contador, no declaraciones. El pago provisional de ISR no se
        calcula aquí.
      </Notice>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-sm font-bold text-[#103D40]">Calcular un mes</h2>
          <p className="text-sm text-[#48606A]">
            El IVA sale de las pólizas del mes; las retenciones y el IMSS, de la nómina que ya pasaste
            a Finanzas.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <FilterSelect label="Mes" value={month} onChange={setMonth} options={recentMonths()} all={null} />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await apiClient.generateTaxWorkpaper({ entityRfc, periodLabel: month });
                  return `Impuestos de ${monthLabel(month)} calculados.`;
                })
              }
              className={BUTTON.primary}
            >
              Calcular
            </button>
          </div>
          <h3 className="pt-2 text-sm font-bold text-[#103D40]">Próximas fechas</h3>
          <Facts rows={data.upcomingCalendar.map((c) => [c.obligation, formatDateMx(c.dueDate)] as const)} />
        </section>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await apiClient.saveTaxRule({
                entityRfc,
                regimenFiscal: regime,
                stateCode,
                ivaRateDecimal: 0.16,
                isnRateDecimal: (Number.parseFloat(isnPct) || 0) / 100,
                validFrom: `${month.slice(0, 4)}-01-01`,
                sourceRef: `Capturado por el restaurante para ${month.slice(0, 4)}`,
              });
              return 'Datos fiscales guardados. Vuelve a calcular el mes.';
            });
          }}
          className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h2 className="text-sm font-bold text-[#103D40]">
            Datos fiscales de {month.slice(0, 4)} · {entityRfc}
          </h2>
          <Field label="Régimen fiscal">
            <select value={regime} onChange={(e) => setRegime(e.target.value)} className={INPUT}>
              {REGIMES.map(([code, name]) => (
                <option key={code} value={code}>
                  {code} · {name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Estado (clave)" hint="SIN = Sinaloa">
              <input required value={stateCode} onChange={(e) => setStateCode(e.target.value)} className={INPUT} />
            </Field>
            <Field label="Impuesto sobre nómina (%)" hint="Confírmalo con tu contador">
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={isnPct}
                onChange={(e) => setIsnPct(e.target.value)}
                className={INPUT}
              />
            </Field>
          </div>
          <button type="submit" disabled={busy} className={BUTTON.dark}>
            Guardar datos fiscales
          </button>
        </form>
      </div>

      {data.workpapers.length === 0 && (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-4 text-sm text-[#48606A]">
          Aún no calculas ningún mes.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.workpapers.map((w) => (
          <article key={w.id} className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold first-letter:uppercase text-[#103D40]">{monthLabel(w.periodLabel)}</h3>
              <Badge tone={STATUS[w.status].tone}>{STATUS[w.status].text}</Badge>
            </div>
            <Facts
              rows={[
                ['IVA cobrado a clientes', formatMxn(w.ivaTransferredChargedCents)],
                ['IVA pagado a proveedores', formatMxn(w.ivaCreditablePaidCents)],
                [
                  w.ivaNetPayableCents < 0 ? 'IVA a favor' : 'IVA por pagar',
                  <strong key="net">{formatMxn(Math.abs(w.ivaNetPayableCents))}</strong>,
                ],
                ['IVA de compras y gastos sin pagar', formatMxn(w.ivaCreditablePendingCents)],
                ['ISR retenido en nómina', formatMxn(w.withholdingsCents)],
                ['IMSS e Infonavit', formatMxn(w.imssInfonavitCents)],
                ['Impuesto estatal sobre nómina', formatMxn(w.statePayrollTaxIsnCents)],
              ]}
            />
            {w.fromLedger !== true && (
              <Notice kind="warn">
                Este cálculo no salió de tus pólizas. Vuelve a calcular el mes.
              </Notice>
            )}
            {w.status === 'bloqueado_regla_faltante' && (
              <Notice kind="warn">
                Guarda los datos fiscales de {w.periodLabel.slice(0, 4)} y vuelve a calcular.
              </Notice>
            )}
            {w.status === 'borrador' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await apiClient.approveTaxWorkpaper(w.id);
                    return `${monthLabel(w.periodLabel)} aprobado.`;
                  })
                }
                className={BUTTON.plain}
              >
                Marcar como revisado
              </button>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
