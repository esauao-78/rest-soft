'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Megaphone, Sparkles } from 'lucide-react';
import { formatMxn, type MarketingOverviewResponse } from '@mesa-norte/contracts';
import { apiClient, getStoredToken } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

export default function MarketingV3Page() {
  const [data, setData] = useState<MarketingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Permiso LFPDPPP (53)
  const [custName, setCustName] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [emailOptIn, setEmailOptIn] = useState(true);
  const [waOptIn, setWaOptIn] = useState(true);

  // Campaña (54)
  const [cmpName, setCmpName] = useState('Promoción fin de semana');
  const [cmpChannel, setCmpChannel] = useState<'email_resend_sandbox' | 'whatsapp_sandbox'>('email_resend_sandbox');

  // Creativo (55) y Post social (56)
  const [productId, setProductId] = useState('prod-california');
  const [socialCaption, setSocialCaption] = useState('Ven a disfrutar nuestros platillos de temporada.');

  const refresh = useCallback(async () => {
    try {
      const ov = await apiClient.getMarketingV3Overview();
      setData(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Marketing.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getStoredToken()) {
      setError('Inicia sesión para acceder a Marketing.');
      setLoading(false);
      return;
    }
    void refresh();
  }, [refresh]);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#103D40]">
      <header className="border-b border-[#DFE5E8] bg-white px-5 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/operacion/mesas"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DFE5E8]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-base font-extrabold inline-flex items-center gap-1.5">
                <Megaphone className="h-4 w-4 text-[#BD400D]" /> Marketing, Creativo IA y Social (53–57)
              </h1>
              <p className="text-[11px] text-[#48606A]">
                CRM LFPDPPP · Campañas Resend/WhatsApp · Estudio creativo · Calendario Zernio/Meta (Sandbox)
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-5 text-xs">
        {loading && <p className="text-[#48606A]">Cargando...</p>}
        {data && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[11px] text-amber-950">
            {data.sandboxNotice}
          </div>
        )}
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

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Consentimientos</p>
                <p className="text-lg font-extrabold">{data.consents.length}</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Campañas Sandbox</p>
                <p className="text-lg font-extrabold">{data.attribution.totalCampaigns}</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Envíos simulados</p>
                <p className="text-lg font-extrabold text-emerald-700">{data.attribution.totalSentSandbox}</p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                <p className="text-[10px] uppercase text-[#48606A]">Atribución</p>
                <p className="text-lg font-extrabold">{formatMxn(data.attribution.totalAttributedRevenueCents)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    await apiClient.upsertMarketingConsent({
                      customerId: `cust-${Date.now().toString(36)}`,
                      customerName: custName,
                      email: custEmail || null,
                      emailOptIn,
                      whatsappOptIn: waOptIn,
                    });
                    setNotice('Consentimiento LFPDPPP guardado.');
                    setCustName('');
                    setCustEmail('');
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
              >
                <h2 className="text-sm font-bold">Permisos de contacto LFPDPPP (53)</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input value={custName} onChange={(e) => setCustName(e.target.value)} required placeholder="Nombre cliente" className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" />
                  <input value={custEmail} onChange={(e) => setCustEmail(e.target.value)} placeholder="Correo electrónico" className="h-9 rounded-lg border border-[#DFE5E8] px-2.5" />
                </div>
                <div className="flex gap-4 text-[11px]">
                  <label className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={emailOptIn} onChange={(e) => setEmailOptIn(e.target.checked)} /> Email
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={waOptIn} onChange={(e) => setWaOptIn(e.target.checked)} /> WhatsApp
                  </label>
                </div>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#103D40] px-4 py-2 font-bold text-white">
                  Guardar consentimiento
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const res = await apiClient.runMarketingCampaignSandbox({
                      name: cmpName,
                      channel: cmpChannel,
                      trigger: 'manual',
                      maxSendsPerContact: 1,
                    });
                    setNotice(`Campaña simulada: ${res.campaign.sentSandboxCount} enviados, ${res.campaign.skippedOptOutCount} omitidos por baja.`);
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
              >
                <h2 className="text-sm font-bold">Campaña Correo / WhatsApp (54 · Sandbox)</h2>
                <input value={cmpName} onChange={(e) => setCmpName(e.target.value)} required className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5" />
                <select value={cmpChannel} onChange={(e) => setCmpChannel(e.target.value as 'email_resend_sandbox' | 'whatsapp_sandbox')} className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2">
                  <option value="email_resend_sandbox">Correo masivo (Resend Sandbox)</option>
                  <option value="whatsapp_sandbox">WhatsApp automatizado (Sandbox)</option>
                </select>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#BD400D] px-4 py-2 font-bold text-white">
                  Ejecutar en Sandbox (0 envíos reales)
                </button>
              </form>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
                <h2 className="text-sm font-bold inline-flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-[#BD400D]" /> Estudio creativo IA (55)
                </h2>
                <div className="flex gap-2">
                  <input value={productId} onChange={(e) => setProductId(e.target.value)} className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5" placeholder="ID producto" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await apiClient.generateMarketingCreative(productId);
                        setNotice('Borrador creativo generado desde catálogo.');
                        await refresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="h-9 rounded-lg bg-[#103D40] px-3 font-bold text-white"
                  >
                    Generar copy
                  </button>
                </div>
                {data.creatives.map((c) => (
                  <div key={c.id} className="rounded-lg bg-[#F8FAFB] p-2.5 text-[11px]">
                    <strong>{c.headline}</strong>
                    <p className="text-[#48606A]">{c.caption}</p>
                    <p className="text-[#103D40]">{c.hashtags.join(' ')}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
                <h2 className="text-sm font-bold">Calendario Social Zernio / Meta (56)</h2>
                <textarea value={socialCaption} onChange={(e) => setSocialCaption(e.target.value)} rows={2} className="w-full rounded-lg border border-[#DFE5E8] p-2 text-[11px]" />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await apiClient.scheduleMarketingSocialPost({
                        provider: 'zernio_sandbox',
                        channel: 'instagram',
                        caption: socialCaption,
                        scheduledFor: '2026-12-25T18:00:00.000Z',
                      });
                      setNotice('Publicación creada en borrador (requiere aprobación manual).');
                      await refresh();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="rounded-lg border border-[#103D40] px-3 py-1.5 font-bold text-[#103D40]"
                >
                  Guardar borrador social
                </button>
                {data.socialPosts.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0F2F4] pt-2 text-[11px]">
                    <span>
                      <strong>{p.channel}</strong> · {p.status} · {formatDateMx(p.scheduledFor.slice(0, 10))}
                    </span>
                    {p.status === 'borrador' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await apiClient.approveMarketingSocialPost(p.id);
                            setNotice('Publicación aprobada (Sandbox).');
                            await refresh();
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900"
                      >
                        Aprobar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
