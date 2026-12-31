'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type AccountingSuiteOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { parseMoney, todayIso } from '@/lib/suite';
import { suiteApi } from '@/lib/suite-api';
import { formatDateMx } from '@/components/common/DateInputMx';
import { BUTTON, Badge, DateField, Field, FilterSelect, INPUT } from '@/components/suite/kit';
import { currentMonth, recentMonths } from './months';

const SAT_FILES = [
  ['catalogo', 'Catálogo'],
  ['balanza', 'Balanza'],
  ['polizas', 'Pólizas'],
] as const;

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AccountingSuiteTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<AccountingSuiteOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetCost, setAssetCost] = useState('');
  const [assetMonths, setAssetMonths] = useState('120');
  const [assetDate, setAssetDate] = useState(() => todayIso());
  const [acquisition, setAcquisition] = useState<'ya_lo_tenia' | 'ya_registrada'>('ya_lo_tenia');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [month, setMonth] = useState(currentMonth);
  const [satMonth, setSatMonth] = useState(currentMonth);
  const [aiQuestion, setAiQuestion] = useState('¿Cuál es mi efectivo y resultado actual?');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getAccountingSuiteOverview(entityId);
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar la suite contable.');
    }
  }, [entityId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await refresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo completar.');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;

  const downloadText = (fileName: string, content: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const costCents = parseMoney(assetCost);
            if (!costCents) throw new Error('Escribe lo que costó el equipo.');
            await apiClient.createFixedAsset({
              code: assetCode,
              name: assetName,
              ownership: 'propio',
              inServiceDate: assetDate,
              costCents,
              usefulLifeMonths: Number.parseInt(assetMonths, 10),
              acquisition,
            });
            setAssetCode('');
            setAssetName('');
            setAssetCost('');
            onNotice(`${assetName} registrado. Ya puedes depreciarlo.`);
          });
        }}
        className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
      >
        <h2 className="text-sm font-bold text-[#103D40]">Equipo y depreciación</h2>
        <p className="text-sm text-[#48606A]">
          Hornos, refrigeradores, mobiliario. Cada mes depreciado crea su póliza al cerrar el mes y se
          resta en tu estado de resultados.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Clave">
            <input required value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={INPUT} placeholder="HORNO-1" />
          </Field>
          <Field label="Equipo">
            <input required value={assetName} onChange={(e) => setAssetName(e.target.value)} className={INPUT} placeholder="Horno de convección" />
          </Field>
          <Field label="Costo sin IVA">
            <input required inputMode="decimal" value={assetCost} onChange={(e) => setAssetCost(e.target.value)} className={INPUT} placeholder="0.00" />
          </Field>
          <Field label="Meses de vida útil" hint="120 = 10 años">
            <input required type="number" min="1" value={assetMonths} onChange={(e) => setAssetMonths(e.target.value)} className={INPUT} />
          </Field>
          <DateField label="Se usa desde" value={assetDate} onChange={setAssetDate} />
          <Field label="¿Cómo entró?">
            <select value={acquisition} onChange={(e) => setAcquisition(e.target.value as typeof acquisition)} className={INPUT}>
              <option value="ya_lo_tenia">Ya lo tenía: agrégalo a la contabilidad</option>
              <option value="ya_registrada">Su compra ya está en Otras transacciones</option>
            </select>
          </Field>
        </div>
        <button type="submit" disabled={busy} className={BUTTON.dark}>
          Agregar equipo
        </button>
      </form>

      {data.assets.length > 0 && (
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <div className="flex flex-wrap items-end gap-3">
            <FilterSelect label="Depreciar hasta" value={month} onChange={setMonth} options={recentMonths()} all={null} />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const { months, assets } = await suiteApi.depreciateAll(month);
                  onNotice(
                    months === 0
                      ? 'Todo tu equipo ya estaba al corriente.'
                      : `Se registraron ${months} ${months === 1 ? 'mes' : 'meses'} de depreciación en ${assets} ${assets === 1 ? 'equipo' : 'equipos'}.`,
                  );
                })
              }
              className={BUTTON.primary}
            >
              Poner al corriente
            </button>
          </div>
          <ul className="divide-y divide-[#EDF1F3] text-sm">
            {data.assets.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <strong>{a.name}</strong> · {a.code}
                  <span className="block text-xs text-[#48606A]">
                    Costo {formatMxn(a.costCents)} · Depreciado {formatMxn(a.accumulatedAccountingDepCents)} ·
                    Desde {formatDateMx(a.inServiceDate)}
                  </span>
                </span>
                {a.status !== 'activo' ? (
                  <Badge tone="muted">{a.status === 'vendido' ? 'Vendido' : 'Dado de baja'}</Badge>
                ) : confirming === a.id ? (
                  <span className="flex flex-wrap gap-2">
                    {(['baja', 'vendido'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await apiClient.disposeFixedAsset(a.id, status);
                            setConfirming(null);
                            onNotice(`${a.name} salió de tu equipo.`);
                          })
                        }
                        className={BUTTON.danger}
                      >
                        {status === 'baja' ? 'Se descompuso' : 'Se vendió'}
                      </button>
                    ))}
                    <button type="button" onClick={() => setConfirming(null)} className={BUTTON.plain}>
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirming(a.id)} className={BUTTON.plain}>
                    Dar de baja
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-sm font-bold text-[#103D40]">Contabilidad electrónica (SAT)</h2>
          <p className="text-sm text-[#48606A]">
            Archivos XML del Anexo 24. Tu contador los valida y los envía; en las pólizas agrega el
            número de orden o trámite que pida el SAT.
          </p>
          <FilterSelect label="Mes" value={satMonth} onChange={setSatMonth} options={recentMonths()} all={null} />
          <div className="flex flex-wrap gap-2">
            {SAT_FILES.map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const res = await apiClient.exportAnnex24Xml(kind, entityId, satMonth);
                    downloadText(res.fileName, res.xml, 'application/xml');
                    onNotice(`Se descargó ${res.fileName}.`);
                  })
                }
                className={BUTTON.plain}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#103D40]">Pasar a otro programa contable</h3>
          <div className="flex flex-wrap gap-2">
            {(['contpaqi', 'coi', 'librepaq', 'alegra'] as const).map((target) => (
              <button
                key={target}
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const res = await apiClient.exportAccountingSoftware(target, entityId);
                    downloadText(res.fileName, res.content, 'text/csv');
                    onNotice(`Se descargó ${res.fileName}.`);
                  })
                }
                className={`${BUTTON.plain} uppercase`}
              >
                {target}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#103D40]">Pregunta por tus números</h3>
        <div className="flex gap-2">
          <input
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await apiClient.askAccountingAiReadOnly(aiQuestion, entityId);
                setAiAnswer(res.answer);
              })
            }
            className="h-9 rounded-lg bg-[#BD400D] px-4 font-bold text-white"
          >
            Consultar
          </button>
        </div>
        {aiAnswer && (
          <p className="rounded-lg bg-[#F8FAFB] p-2.5 text-[11px] text-[#103D40]">{aiAnswer}</p>
        )}
      </div>
    </div>
  );
}
