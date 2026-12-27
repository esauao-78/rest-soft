'use client';

import { useCallback, useEffect, useState } from 'react';
import { Printer, RefreshCw, Trash2 } from 'lucide-react';
import type { OfflinePendingOrderOp } from '@mesa-norte/contracts';
import { useBranchSession } from '@/components/suite/hooks';
import { BUTTON, Field, INPUT, Notice, SuiteShell, Toggle } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import {
  deleteOfflineOperation,
  listOfflineOperations,
  saveOfflineOperation,
} from '@/lib/offline-queue';
import { printReceipt } from '@/lib/print-order';
import {
  DEFAULT_PRINT_SETTINGS,
  getPrintSettings,
  savePrintSettings,
  type PrintSettings,
} from '@/lib/print-settings';

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4 sm:p-5';

export default function ImpresionPage() {
  const { branchId, label, error: sessionError } = useBranchSession();
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [pending, setPending] = useState<OfflinePendingOrderOp[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => setSettings(getPrintSettings()), []);
  const change = (patch: Partial<PrintSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    savePrintSettings(next);
  };

  // Pedidos que una versión anterior guardó en este equipo sin internet
  const loadPending = useCallback(async () => {
    if (!branchId) return;
    const saved = await listOfflineOperations(branchId);
    setPending(saved.filter((op) => op.status !== 'sincronizado'));
  }, [branchId]);
  useEffect(() => void loadPending(), [loadPending]);

  const sync = async () => {
    if (!branchId) return;
    setBusy(true);
    let failed = 0;
    for (const op of pending) {
      try {
        const res = await apiClient.createOrder(
          branchId,
          {
            channel: op.channel,
            customer: { name: op.customerName },
            items: op.items.map(({ productId, quantity, note }) => ({ productId, quantity, note })),
          },
          op.idempotencyKey,
        );
        await saveOfflineOperation({
          ...op,
          status: 'sincronizado',
          serverOrderId: res.order.id,
          serverFolio: res.order.folio,
          syncedAt: new Date().toISOString(),
        });
      } catch {
        failed += 1;
      }
    }
    await loadPending();
    setBusy(false);
    setMessage(
      failed > 0
        ? { kind: 'error', text: `No se pudieron enviar ${failed} pedidos. Intenta de nuevo.` }
        : { kind: 'ok', text: 'Pedidos enviados. Revísalos en Pedidos y comandas.' },
    );
  };

  return (
    <SuiteShell title="Impresión" label={label}>
      {sessionError && <Notice kind="error">{sessionError}</Notice>}
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}

      {pending.length > 0 && (
        <section className={CARD}>
          <h2 className="text-base font-bold">Pedidos guardados sin internet ({pending.length})</h2>
          <ul className="space-y-2 text-sm">
            {pending.map((op) => (
              <li key={op.clientOpId} className="flex items-center justify-between gap-3">
                <span>
                  <strong>{op.customerName}</strong> ·{' '}
                  {op.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}
                </span>
                <button
                  type="button"
                  aria-label={`Descartar pedido de ${op.customerName}`}
                  onClick={() => void deleteOfflineOperation(op.clientOpId).then(loadPending)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center text-[#9B1C1C]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={() => void sync()} className={BUTTON.dark}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Enviar pedidos
          </button>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={CARD}>
          <div>
            <h2 className="text-base font-bold">Impresora de este equipo</h2>
            <p className="text-sm text-[#48606A]">
              Se guarda solo en este equipo. Configura igual la computadora de caja y la de cocina.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ancho del papel">
              <select
                value={settings.widthMm}
                onChange={(e) => change({ widthMm: e.target.value === '58' ? 58 : 80 })}
                className={INPUT}
              >
                <option value={80}>80 mm</option>
                <option value={58}>58 mm</option>
              </select>
            </Field>
            <Field label="Copias">
              <select
                value={settings.copies}
                onChange={(e) => change({ copies: Number(e.target.value) })}
                className={INPUT}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
          </div>
          <div>
            <Toggle
              label="Imprimir el ticket al terminar de cobrar"
              checked={settings.autoTicket}
              onChange={(autoTicket) => change({ autoTicket })}
            />
            <Toggle
              label="Imprimir cada comanda al llegar al monitor"
              checked={settings.autoKitchen}
              onChange={(autoKitchen) => change({ autoKitchen })}
            />
            <p className="text-sm text-[#48606A]">La estación de cada producto se elige en Productos → Área de impresión.</p>
          </div>
          <button
            type="button"
            onClick={() =>
              printReceipt(
                `<h1>Prueba</h1><h2>Papel de ${settings.widthMm} mm</h2><hr><p class="i">2 Producto</p><p class="n">Con nota</p><hr><div class="r t"><span>Total</span><span>$0.00</span></div>`,
              )
            }
            className={BUTTON.primary}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Imprimir prueba
          </button>
        </section>

        <section className={CARD}>
          <h2 className="text-base font-bold">Cómo dejarla lista</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
            <li>Instala la impresora de tickets en el equipo, como cualquier impresora.</li>
            <li>Ponla como predeterminada y elige el tamaño de papel del rollo.</li>
            <li>Toca «Imprimir prueba». En la ventana, deja los márgenes en «Ninguno».</li>
            <li>
              Para que imprima sin preguntar, abre Chrome con un acceso directo que termine en{' '}
              <code className="rounded bg-[#F6F7F9] px-1">--kiosk-printing</code>. Cierra antes
              todas las ventanas de Chrome.
            </li>
            <li>
              Para cocina o barra, deja abierto su monitor en la computadora conectada a esa
              impresora.
            </li>
          </ol>
          <h3 className="text-sm font-bold">Si se va el internet</h3>
          <p className="text-sm leading-relaxed text-[#48606A]">
            Restia necesita conexión para tomar pedidos y cobrar. Anota las comandas en papel y
            captúralas cuando vuelva. No des por pagada una tarjeta que la terminal no aprobó.
          </p>
        </section>
      </div>
    </SuiteShell>
  );
}
