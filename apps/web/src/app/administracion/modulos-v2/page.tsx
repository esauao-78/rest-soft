'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Layers } from 'lucide-react';
import { formatMxn, type V2ModulesOverviewResponse } from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId, getStoredToken } from '@/lib/api-client';

export default function ModulosV2Page() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [data, setData] = useState<V2ModulesOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [chkTitle, setChkTitle] = useState('Apertura cocina');
  const [npsName, setNpsName] = useState('');
  const [npsScore, setNpsScore] = useState('10');
  const [npsComment, setNpsComment] = useState('');

  const refresh = useCallback(async (targetBranchId: string) => {
    try {
      const ov = await apiClient.getV2Overview(targetBranchId);
      setData(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar módulos V2.');
    }
  }, []);

  useEffect(() => {
    if (!getStoredToken()) {
      setError('Inicia sesión para ver los módulos V2.');
      return;
    }
    const stored = getStoredBranchId();
    if (stored) {
      setBranchId(stored);
      void refresh(stored);
    } else {
      void apiClient.getMe().then((me) => {
        const b = me.session.allowedBranches[0]?.id;
        if (b) {
          setBranchId(b);
          void refresh(b);
        }
      });
    }
  }, [refresh]);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#103D40]">
      <header className="border-b border-[#DFE5E8] bg-white px-5 py-3">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE5E8]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-base font-extrabold inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-[#BD400D]" /> Suite Operativa V2 (Fases 23–32)
            </h1>
            <p className="text-[11px] text-[#48606A]">
              RH WhatsApp · Talento · Checklists · Equipos · Compras · Ingeniería de Menú IA · NPS · Automatizaciones
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-5 text-xs">
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-emerald-900">
            <CheckCircle2 className="h-4 w-4" /> {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-red-900">
            {error}
          </div>
        )}

        {data && branchId && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Equipos activos (26)</p>
                <p className="text-lg font-extrabold">{data.activeEquipmentCount}</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">NPS promedio (29)</p>
                <p className="text-lg font-extrabold text-emerald-700">{data.npsAverage}/10</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Checklists (25)</p>
                <p className="text-lg font-extrabold">{data.checklists.length}</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Automatizaciones (31)</p>
                <p className="text-lg font-extrabold">{data.automations.length}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
                <h2 className="text-sm font-bold">Checklists operativos por turno (25)</h2>
                <div className="flex gap-2">
                  <input value={chkTitle} onChange={(e) => setChkTitle(e.target.value)} className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await apiClient.createV2Checklist({
                          branchId,
                          shift: 'apertura',
                          title: chkTitle,
                          labels: ['Revisar refrigeración', 'Verificar limpieza de barras', 'Encender comandas'],
                        });
                        setNotice('Checklist de turno creado.');
                        await refresh(branchId);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="h-9 rounded-lg bg-[#103D40] px-3 font-bold text-white"
                  >
                    + Crear
                  </button>
                </div>
                {data.checklists.map((c) => (
                  <div key={c.id} className="rounded-lg bg-[#F8FAFB] p-2.5 space-y-1">
                    <strong>{c.title}</strong> ({c.shift})
                    {c.items.map((it) => (
                      <label key={it.id} className="flex items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={it.done}
                          onChange={async () => {
                            await apiClient.toggleV2ChecklistItem(c.id, it.id);
                            await refresh(branchId);
                          }}
                        />
                        <span className={it.done ? 'line-through text-[#48606A]' : ''}>{it.label}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    await apiClient.createV2Survey({
                      branchId,
                      guestName: npsName || 'Comensal',
                      score: Number.parseInt(npsScore, 10) || 10,
                      comment: npsComment,
                    });
                    setNotice('Encuesta NPS registrada.');
                    setNpsName('');
                    setNpsComment('');
                    await refresh(branchId);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
              >
                <h2 className="text-sm font-bold">Reputación y NPS (29)</h2>
                <div className="grid grid-cols-3 gap-2">
                  <input value={npsName} onChange={(e) => setNpsName(e.target.value)} placeholder="Comensal" className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 col-span-2" />
                  <input type="number" min="0" max="10" value={npsScore} onChange={(e) => setNpsScore(e.target.value)} className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" />
                </div>
                <input value={npsComment} onChange={(e) => setNpsComment(e.target.value)} placeholder="Comentario" className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5" />
                <button type="submit" disabled={busy} className="rounded-lg bg-[#BD400D] px-4 py-2 font-bold text-white">
                  Registrar encuesta
                </button>
              </form>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
                <h2 className="text-sm font-bold">Ingeniería de menú IA (28B)</h2>
                {data.menuRecommendations.map((m) => (
                  <div key={m.productName} className="flex justify-between border-b border-[#F0F2F4] py-1 text-[11px]">
                    <span>
                      <strong>{m.productName}</strong> ({m.classification}) — {m.suggestion}
                    </span>
                    <span className="font-mono font-bold">{m.marginPct}%</span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
                <h2 className="text-sm font-bold">Pantalla de pedidos (30) · Últimos tickets</h2>
                {data.orderDisplayTickets.length === 0 ? (
                  <p className="text-[11px] text-[#48606A]">Sin pedidos activos en este turno.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {data.orderDisplayTickets.map((t) => (
                      <div key={t.id} className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] p-2 text-center">
                        <p className="font-mono font-bold">{t.folio}</p>
                        <p className="text-[10px] uppercase text-[#48606A]">{t.status}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {data.purchaseOrders.length > 0 && (
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-bold mb-2">Órdenes de compra (27)</h2>
                {data.purchaseOrders.map((po) => (
                  <p key={po.id} className="text-[11px]">
                    <strong>{po.folio}</strong> · {po.supplierName} · {formatMxn(po.totalCents)} · {po.status}
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
