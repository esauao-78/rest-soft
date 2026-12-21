'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type CfdiVaultOverviewResponse,
} from '@mesa-norte/contracts';
import { AlertTriangle, CheckCircle2, FileUp, ShieldCheck } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  branchId: string;
}

export function CfdiVaultPanel({ branchId }: Props) {
  const [data, setData] = useState<CfdiVaultOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [purchaseRef, setPurchaseRef] = useState('');
  const [satStatus, setSatStatus] = useState<'vigente' | 'cancelado'>('vigente');

  const refresh = useCallback(async () => {
    try {
      const ov = await apiClient.getCfdiVaultOverview(branchId);
      setData(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la bóveda CFDI.');
    }
  }, [branchId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) {
    return (
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-xs text-[#48606A]">
        Cargando bóveda de CFDI recibidos y emitidos...
      </div>
    );
  }

  return (
    <div className="space-y-5 text-xs">
      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-[11px] text-blue-950">
        {data.notice}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-red-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Comprobantes en bóveda</p>
          <p className="text-lg font-extrabold text-[#103D40]">{data.records.length}</p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Diferencias / revisión</p>
          <p className="text-lg font-extrabold text-amber-700">{data.differencesCount}</p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Duplicados prevenidos</p>
          <p className="text-lg font-extrabold text-emerald-700">{data.duplicatesPreventedCount}</p>
        </div>
      </div>

      {/* Carga XML segura (XXE-safe) */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-[#103D40] inline-flex items-center gap-1.5">
          <FileUp className="h-4 w-4" /> Importar XML CFDI (validación segura sin entidades externas)
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            value={purchaseRef}
            onChange={(e) => setPurchaseRef(e.target.value)}
            placeholder="Ref. compra previa (opcional)"
            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <select
            value={satStatus}
            onChange={(e) => setSatStatus(e.target.value as 'vigente' | 'cancelado')}
            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
          >
            <option value="vigente">Estado SAT: Vigente</option>
            <option value="cancelado">Estado SAT: Cancelado</option>
          </select>
          <label className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg bg-[#103D40] px-4 font-bold text-white">
            Seleccionar XML
            <input
              type="file"
              accept=".xml"
              className="hidden"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const text = await file.text();
                  const res = await apiClient.importCfdiVaultXml({
                    branchId,
                    xmlContent: text,
                    reportedSatStatus: satStatus,
                    matchedPurchaseRef: purchaseRef.trim() || null,
                  });
                  setNotice(
                    res.deduplicated
                      ? `XML ${res.record.uuid} ya existía (no se duplicó gasto, inventario ni IVA).`
                      : `XML ${res.record.uuid} importado como ${res.record.classification}.`,
                  );
                  await refresh();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'No se pudo importar el XML.');
                } finally {
                  setBusy(false);
                  e.target.value = '';
                }
              }}
            />
          </label>
        </div>
      </div>

      {/* Conector SAT independiente */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#103D40] inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4" /> Conector SAT Descarga Masiva (separado de Facturama)
          </h3>
          <span className="rounded-full bg-[#F0F2F4] px-2.5 py-0.5 text-[10px] font-semibold">
            {data.satConnector.consentGranted ? 'Consentimiento activo' : 'Sin consentimiento'}
          </span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await apiClient.configureSatDownloadConnector({
                branchId,
                consentGranted: !data.satConnector.consentGranted,
                hasSeparateDownloadCredentials: !data.satConnector.consentGranted,
              });
              setNotice('Configuración de consentimiento SAT actualizada (modo Sandbox).');
              await refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'No se pudo actualizar el conector.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-lg border border-[#103D40] px-3 py-1.5 font-bold text-[#103D40]"
        >
          {data.satConnector.consentGranted ? 'Revocar consentimiento SAT' : 'Otorgar consentimiento (Sandbox)'}
        </button>
      </div>

      {/* Listado de comprobantes */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#103D40]">Comprobantes en bóveda ({data.records.length})</h3>
        {data.records.length === 0 ? (
          <p className="text-[11px] text-[#48606A]">
            Aún no hay XML importados. Sube un CFDI para validar duplicados, RFC ajeno, cancelados y conciliación con compras.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[#48606A]">
                  <th className="py-1 pr-2">Fecha</th>
                  <th className="py-1 pr-2">UUID</th>
                  <th className="py-1 pr-2">Emisor</th>
                  <th className="py-1 pr-2">Clasificación</th>
                  <th className="py-1 pr-2 text-right">Total</th>
                  <th className="py-1">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F4]">
                {data.records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1.5 pr-2 whitespace-nowrap">{formatDateMx(r.issueDate)}</td>
                    <td className="py-1.5 pr-2 font-mono">{r.uuid.slice(0, 13)}…</td>
                    <td className="py-1.5 pr-2">{r.issuerRfc}</td>
                    <td className="py-1.5 pr-2 font-semibold">{r.classification}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(r.totalCents)}</td>
                    <td className="py-1.5">
                      {!r.humanApproved ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await apiClient.approveCfdiVaultRecord(r.id, 'Aprobado por usuario');
                              await refresh();
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900"
                        >
                          Aprobar
                        </button>
                      ) : (
                        <span className="text-emerald-700">✓</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
