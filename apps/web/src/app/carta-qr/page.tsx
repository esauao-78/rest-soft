'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, QrCode, Receipt, UtensilsCrossed } from 'lucide-react';
import { formatMxn, type CatalogProduct, type TableQrSession } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

export default function CartaQrMesaPage() {
  const [token, setToken] = useState('');
  const [qr, setQr] = useState<TableQrSession | null>(null);
  const [restaurantName, setRestaurantName] = useState('Restia');
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadToken = async (rawToken: string) => {
    if (!rawToken.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.getPublicQrMenu(rawToken.trim());
      setQr(res.qr);
      setProducts(res.products);
      if (res.restaurantName) setRestaurantName(res.restaurantName);
    } catch (err) {
      setQr(null);
      setError(err instanceof Error ? err.message : 'Sesión QR inválida o caducada.');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const t = new URLSearchParams(window.location.search).get('token');
    if (t) {
      setToken(t);
      void loadToken(t);
    }
  }, []);

  const handleOrderOne = async (productId: string) => {
    if (!token) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.placePublicQrOrder(
        token,
        [{ productId, quantity: 1 }],
        `qr-${token}-${productId}-${Date.now()}`,
      );
      setNotice(`Pedido ${res.order.folio} enviado a cocina para Mesa #${res.qr.tableNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar pedido QR.');
    }
  };

  const handleRequestBill = async () => {
    if (!token) return;
    setError(null);
    try {
      const res = await apiClient.requestBillFromQr(token);
      setNotice(`Cuenta solicitada para Mesa #${res.tableNumber}. Tu mesero se acerca.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo pedir la cuenta.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-6 text-[#162A32]">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="rounded-2xl bg-[#103D40] p-5 text-white">
          <div className="flex items-center gap-2 text-xs text-white/80">
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Carta QR por mesa · Sesión rotatoria</span>
          </div>
          <h1 className="mt-1 text-xl font-extrabold">
            {qr ? `${restaurantName} · Mesa #${qr.tableNumber}` : 'Validar sesión QR'}
          </h1>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Token QR de mesa..."
            className="h-10 flex-1 rounded-xl border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => void loadToken(token)}
            className="h-10 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
          >
            Validar
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {qr && (
          <>
            <button
              type="button"
              onClick={() => void handleRequestBill()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] text-sm font-extrabold text-white"
            >
              <Receipt className="h-4 w-4" aria-hidden="true" />
              <span>Pedir la cuenta</span>
            </button>

            <div className="space-y-2">
              {products.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#EEF4F4]">
                      {p.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.imageUrl}
                          alt={p.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#48606A]/70">
                          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-sm font-bold">{p.name}</div>
                      <div className="font-mono text-xs text-[#103D40]">
                        {formatMxn(p.basePriceCents)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleOrderOne(p.id)}
                    className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    + Pedir
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
