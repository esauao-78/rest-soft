'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type AccountingSuiteOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AccountingSuiteTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<AccountingSuiteOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [assetCode, setAssetCode] = useState('AF-001');
  const [assetName, setAssetName] = useState('Horno industrial');
  const [assetCostMxn, setAssetCostMxn] = useState('60000');
  const [assetMonths, setAssetMonths] = useState('60');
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
      {/* Fase 40 · Activos fijos y depreciaciones */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await apiClient.createFixedAsset({
              code: assetCode,
              name: assetName,
              ownership: 'propio',
              inServiceDate: '2026-01-01',
              costCents: Math.round((Number.parseFloat(assetCostMxn) || 0) * 100),
              usefulLifeMonths: Number.parseInt(assetMonths, 10) || 60,
            });
            onNotice(`Activo ${assetCode} registrado.`);
            await refresh();
          } catch (err) {
            onError(err instanceof Error ? err.message : 'Error al registrar activo.');
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
      >
        <h3 className="text-sm font-bold text-[#103D40]">
          Activos fijos y depreciaciones (Fase 40)
        </h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" placeholder="Código" />
          <input value={assetName} onChange={(e) => setAssetName(e.target.value)} className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 sm:col-span-2" placeholder="Nombre" />
          <input type="number" value={assetCostMxn} onChange={(e) => setAssetCostMxn(e.target.value)} className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" placeholder="Costo $" />
          <input type="number" value={assetMonths} onChange={(e) => setAssetMonths(e.target.value)} className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" placeholder="Meses" />
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-[#103D40] px-4 py-2 font-bold text-white">
          + Alta activo fijo
        </button>
        {data.assets.length > 0 && (
          <div className="space-y-1 border-t border-[#F0F2F4] pt-2 text-[11px]">
            {data.assets.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{a.code}</strong> · {a.name} ({a.status}) · Costo {formatMxn(a.costCents)} · Dep. acum. {formatMxn(a.accumulatedAccountingDepCents)} · Alta {formatDateMx(a.inServiceDate)}
                </span>
                {a.status === 'activo' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const r = await apiClient.depreciateFixedAsset(a.id, '2026-12');
                        onNotice(r.skipped ? r.reason ?? 'Omitido' : `Depreciación 2026-12 ejecutada.`);
                        await refresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded border border-[#103D40] px-2 py-0.5 text-[10px] font-bold text-[#103D40]"
                  >
                    Depreciar 12/2026
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Fase 44 · Anexo 24 SAT y Fase 49 · Intercambio contable */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#103D40]">Contabilidad electrónica Anexo 24 (Fase 44)</h3>
          <div className="flex flex-wrap gap-2">
            {(['catalogo', 'balanza', 'polizas'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={async () => {
                  const res = await apiClient.exportAnnex24Xml(kind, entityId, '2026-12');
                  downloadText(res.fileName, res.xml, 'application/xml');
                  onNotice(`XML Anexo 24 generado: ${res.fileName}`);
                }}
                className="rounded-lg border border-[#103D40] px-3 py-1.5 font-bold text-[#103D40] capitalize"
              >
                XML {kind}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#103D40]">Intercambio contable (Fase 49)</h3>
          <div className="flex flex-wrap gap-2">
            {(['contpaqi', 'coi', 'librepaq', 'alegra'] as const).map((target) => (
              <button
                key={target}
                type="button"
                onClick={async () => {
                  const res = await apiClient.exportAccountingSoftware(target, entityId);
                  downloadText(res.fileName, res.content, 'text/csv');
                  onNotice(`Exportado para ${target.toUpperCase()}: ${res.fileName}`);
                }}
                className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] px-3 py-1.5 font-bold text-[#103D40] uppercase"
              >
                {target}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Fase 48 · Contador IA solo lectura */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#103D40]">Contador IA — Solo lectura (Fase 48)</h3>
        <div className="flex gap-2">
          <input
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <button
            type="button"
            onClick={async () => {
              const res = await apiClient.askAccountingAiReadOnly(aiQuestion, entityId);
              setAiAnswer(res.answer);
            }}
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
