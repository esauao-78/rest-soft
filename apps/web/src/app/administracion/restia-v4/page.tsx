'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Boxes,
  CheckCircle2,
  Cpu,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type {
  V4ApprovalDraft,
  V4CentralConsolidation,
  V4ExecutiveBriefing,
  V4InventoryTransfer,
  V4LoyaltyWalletPass,
  V4ProductionLot,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

interface V4Overview {
  walletPasses: V4LoyaltyWalletPass[];
  consolidations: V4CentralConsolidation[];
  productionLots: V4ProductionLot[];
  transfers: V4InventoryTransfer[];
  approvalDrafts: V4ApprovalDraft[];
  executiveBriefing: V4ExecutiveBriefing;
}

export default function RestiaV4SuiteHubPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [data, setData] = useState<V4Overview | null>(null);
  const [tab, setTab] = useState<'ejecutivo' | 'cadena' | 'wallets' | 'borradores'>('ejecutivo');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async (targetBranchId: string) => {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}/branches/${encodeURIComponent(targetBranchId)}/v4/overview`,
      {
        headers: {
          Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
        },
      },
    );
    if (!res.ok) throw new Error('No se pudo cargar el centro RESTIA 4.0.');
    setData((await res.json()) as V4Overview);
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) return;
        setBranchId(branch.id);
        setBranchName(branch.name);
        await loadData(branch.id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Error de sesión.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleCreateDemoDraft = async () => {
    if (!branchId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}/branches/${encodeURIComponent(branchId)}/v4/executive/drafts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
          },
          body: JSON.stringify({
            kind: 'compra',
            summary: 'Propuesta de compra sugerida por pronóstico semanal (requiere autorización)',
            estimatedImpactMxn: 3250,
            messageIdempotencyKey: `ui-draft-${Date.now()}`,
          }),
        },
      );
      if (!res.ok) throw new Error('No se pudo crear borrador.');
      await loadData(branchId);
      setNotice('Borrador de autorización creado (sin ejecutar compra real).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear borrador.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-12 text-[#162A32]">
      <header className="border-b border-[#DFE5E8] bg-[#103D40] px-4 py-3 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              href="/operacion/mesas"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-sm font-extrabold">
                RESTIA 4.0 · Resumen Ejecutivo, Cadena y Wallets · {branchName}
              </h1>
              <p className="text-[11px] text-white/75">
                Fases 59–69: Fidelización, Wallets, Pronóstico IA, Cocina Central, Lotes y Autorizaciones.
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-[#9B1C1C]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-[#0B6640]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading || !data ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-12 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Cargando suite RESTIA 4.0…
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { key: 'ejecutivo', label: 'Resumen Ejecutivo IA (68)', icon: Cpu },
                  { key: 'cadena', label: 'Almacén, Cocina Central y Lotes (63–65)', icon: Boxes },
                  { key: 'wallets', label: 'Apple / Google Wallet (59–60)', icon: Wallet },
                  { key: 'borradores', label: `Autorizaciones WhatsApp (${data.approvalDrafts.length})`, icon: Sparkles },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold ${
                      tab === t.key
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#48606A]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {tab === 'ejecutivo' && (
              <section className="space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-[#103D40]">
                    <BarChart3 className="h-5 w-5" />
                    Resumen Ejecutivo (Solo Lectura · Datos Verificados)
                  </h2>
                  <span className="rounded-lg bg-[#EBF4F4] px-2.5 py-1 text-[10px] font-bold text-[#103D40]">
                    Corte: {new Date(data.executiveBriefing.asOfIso).toLocaleTimeString('es-MX')}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-[#F6F7F9] p-3.5">
                    <div className="text-[11px] font-bold text-[#48606A]">Ventas analizadas</div>
                    <div className="mt-1 font-mono text-xl font-black text-[#162A32]">
                      ${data.executiveBriefing.salesMxn.toLocaleString('es-MX')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3.5">
                    <div className="text-[11px] font-bold text-[#48606A]">Contribución</div>
                    <div className="mt-1 font-mono text-xl font-black text-[#0B6640]">
                      ${data.executiveBriefing.contributionMxn.toLocaleString('es-MX')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3.5">
                    <div className="text-[11px] font-bold text-[#48606A]">Utilidad neta</div>
                    <div className="mt-1 text-xs font-bold text-amber-800">
                      {data.executiveBriefing.netProfitMxn !== null
                        ? `$${data.executiveBriefing.netProfitMxn.toLocaleString('es-MX')}`
                        : data.executiveBriefing.netProfitNote}
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5">
                  <div className="text-xs font-extrabold text-[#103D40]">
                    Prioridades sugeridas por impacto (máx. 3)
                  </div>
                  {data.executiveBriefing.topIssues.map((issue, idx) => (
                    <div key={idx} className="text-xs text-[#162A32]">
                      {idx + 1}. {issue}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {tab === 'cadena' && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5">
                <h2 className="text-sm font-extrabold">
                  Lotes de Cocina Central ({data.productionLots.length}) · Consolidaciones (
                  {data.consolidations.length}) · Traspasos ({data.transfers.length})
                </h2>
                {data.productionLots.length === 0 ? (
                  <p className="text-xs text-[#48606A]">
                    Sin lotes registrados aún. Los lotes protegen trazabilidad, costo útil real y
                    bloqueo inmediato ante retiros/cuarentena.
                  </p>
                ) : (
                  data.productionLots.map((lot) => (
                    <div
                      key={lot.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div>
                        <strong>{lot.batchCode}</strong> · {lot.productName} · Útil:{' '}
                        {lot.usableOutputKg} kg (${lot.unitCostPerKgMxn}/kg)
                      </div>
                      {lot.quarantined && (
                        <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          <ShieldAlert className="h-3 w-3" /> En cuarentena / bloqueado
                        </span>
                      )}
                    </div>
                  ))
                )}
              </section>
            )}

            {tab === 'wallets' && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5">
                <h2 className="text-sm font-extrabold">
                  Pases Digitales Apple Wallet y Google Wallet ({data.walletPasses.length})
                </h2>
                <p className="text-xs text-[#48606A]">
                  Modo Sandbox activo: QR opaco revocable sin exponer teléfono, correo ni datos
                  fiscales. Al activar certificados oficiales de Apple/Google se habilita emisión
                  pública.
                </p>
                {data.walletPasses.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <strong>{p.programName}</strong> ({p.provider}) · QR:{' '}
                      <code className="font-mono font-bold">{p.opaqueQrToken}</code>
                    </div>
                    <span className="font-mono font-bold text-[#103D40]">
                      {p.revoked ? 'REVOCADO' : `${p.pointsBalance} pts`}
                    </span>
                  </div>
                ))}
              </section>
            )}

            {tab === 'borradores' && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold">
                    Centro de Borradores y Autorizaciones (WhatsApp / IA)
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreateDemoDraft()}
                    className="h-9 rounded-xl bg-[#BD400D] px-3 text-xs font-bold text-white"
                  >
                    + Crear borrador de prueba
                  </button>
                </div>
                {data.approvalDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <span className="font-extrabold uppercase text-[#103D40]">{d.kind}</span> ·{' '}
                      {d.summary}
                    </div>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 uppercase">
                      {d.status}
                    </span>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
