'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { ArrowLeft, Printer, QrCode, RefreshCw, Store } from 'lucide-react';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

interface PrintableQrCard {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  dataUrl: string;
}

export default function QrMesasImprimiblesPage() {
  const [orgName, setOrgName] = useState('Restia');
  const [branchName, setBranchName] = useState('');
  const [cards, setCards] = useState<PrintableQrCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const me = await apiClient.getMe();
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes una sucursal asignada.');
          setLoading(false);
          return;
        }
        setBranchName(branch.name);

        const [cfgRes, floorRes] = await Promise.all([
          apiClient.getBranchConfig(branch.id),
          apiClient.getBranchFloor(branch.id),
        ]);
        if (!active) return;

        const name =
          cfgRes.profile?.organizationName?.trim() || me.session.organization.name;
        const slug = cfgRes.profile?.slug?.trim() || '';
        setOrgName(name);

        if (!slug) {
          setError(
            'Primero configura el nombre y enlace de tu tienda en Configuración → Restaurante y cajas.',
          );
          setLoading(false);
          return;
        }

        const origin = window.location.origin;
        const baseStoreUrl = `${origin}/tienda?slug=${encodeURIComponent(slug)}`;

        const targets: Array<{ id: string; title: string; subtitle: string; url: string }> = [
          {
            id: 'general-store',
            title: 'Tienda en línea general',
            subtitle: 'Para llevar / Domicilio · Menú completo',
            url: baseStoreUrl,
          },
          ...[...(floorRes.floor.tables ?? [])]
            .sort((a, b) => a.number - b.number)
            .map((t) => ({
              id: t.id,
              title: `MESA #${t.number}`,
              subtitle: 'Escanea para ordenar directo a cocina',
              url: `${baseStoreUrl}&mesa=${t.number}`,
            })),
        ];

        const generated: PrintableQrCard[] = await Promise.all(
          targets.map(async (item) => ({
            ...item,
            dataUrl: await QRCode.toDataURL(item.url, {
              width: 360,
              margin: 2,
              color: { dark: '#103D40', light: '#FFFFFF' },
              errorCorrectionLevel: 'M',
            }),
          })),
        );

        if (active) setCards(generated);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'No se pudieron generar los QRs.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="border-b border-[#DFE5E8] bg-[#103D40] px-4 py-3 text-white print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Link
              href="/operacion/mesas"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
              aria-label="Volver a mesas"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-sm font-extrabold">Códigos QR fijos por mesa (imprimibles)</h1>
              <p className="text-[11px] text-white/75">
                {orgName} · {branchName} · Al escanear, el pedido llega directo a cocina con el número de mesa.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={cards.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#BD400D] px-4 text-xs font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-40"
          >
            <Printer className="h-4 w-4" />
            Imprimir QRs / Guardar PDF
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl p-4 sm:p-6">
        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-12 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Generando códigos QR de tus mesas…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-[#9B1C1C]">
            {error}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-4">
            {cards.map((card) => (
              <div
                key={card.id}
                className="flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-[#103D40]/20 bg-white p-5 text-center shadow-sm print:shadow-none"
              >
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#103D40]">
                  {card.id === 'general-store' ? (
                    <Store className="h-3.5 w-3.5" />
                  ) : (
                    <QrCode className="h-3.5 w-3.5" />
                  )}
                  <span>{orgName}</span>
                </div>
                <div className="mt-1 text-xl font-black text-[#162A32]">{card.title}</div>
                <p className="text-[11px] text-[#48606A]">{card.subtitle}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={card.dataUrl}
                  alt={`QR ${card.title}`}
                  className="my-3 h-48 w-48 rounded-xl border border-[#DFE5E8] p-1.5"
                />
                <div className="w-full truncate rounded-lg bg-[#F6F7F9] px-2.5 py-1 font-mono text-[10px] text-[#48606A] print:hidden">
                  {card.url}
                </div>
                <div className="mt-2 text-[11px] font-bold text-[#BD400D]">
                  Escanea con la cámara de tu celular
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
