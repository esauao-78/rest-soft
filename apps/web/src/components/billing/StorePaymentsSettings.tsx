'use client';

import { useEffect, useState } from 'react';
import type { GlobalPaymentGatewayConfig } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

const INPUT = 'h-11 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-sm';

/** Plataforma: aplicación con la que cada restaurante conecta su cuenta de Mercado Pago */
export function StorePaymentsSettings({
  platformToken,
  config,
  onSaved,
}: {
  platformToken: string;
  config: GlobalPaymentGatewayConfig;
  onSaved: () => Promise<void>;
}) {
  const [mode, setMode] = useState(config.storePaymentsMode ?? 'off');
  const [appId, setAppId] = useState(config.mercadoPagoAppId ?? '');
  const [secret, setSecret] = useState('');
  const [origin, setOrigin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <form
      aria-label="Cobro en las tiendas de los restaurantes"
      className="space-y-3 border-t border-[#DFE5E8] pt-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setResult(null);
        try {
          await apiClient.updatePlatformPaymentGateways(platformToken, {
            storePaymentsMode: mode,
            mercadoPagoAppId: appId.trim(),
            mercadoPagoClientSecret: secret.trim() || undefined,
          });
          setSecret('');
          await onSaved();
          setResult('Guardado.');
        } catch (err) {
          setResult(err instanceof Error ? err.message : 'No se pudo guardar.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="font-extrabold text-[#103D40]">Cobro en las tiendas de los restaurantes</h3>
      <p className="text-[#48606A]">
        Cada restaurante conecta su cuenta con un botón y recibe su dinero directo. En tu aplicación
        de Mercado Pago agrega esta <strong>URL de redireccionamiento</strong>:
      </p>
      <code className="block break-all rounded-lg bg-white p-2 text-xs">
        {origin}/conectar-mercadopago
      </code>
      <label className="block font-semibold">
        Número de aplicación
        <input
          type="text"
          inputMode="numeric"
          value={appId}
          onChange={(e) => setAppId(e.target.value)}
          className={`${INPUT} mt-1 font-normal`}
        />
      </label>
      <label className="block font-semibold">
        Client Secret
        <input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={config.hasMercadoPagoClientSecret ? 'Guardado; escribe para reemplazar' : ''}
          className={`${INPUT} mt-1 font-normal`}
        />
      </label>
      <label className="block font-semibold">
        Estado
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
          className={`${INPUT} mt-1 font-normal`}
        >
          <option value="off">Apagado</option>
          <option value="test">Prueba (no cobra dinero real)</option>
          <option value="live">Activo (cobros reales)</option>
        </select>
      </label>
      <p className="text-[#48606A]">
        Al cambiar entre prueba y activo, cada restaurante debe conectar su cuenta otra vez.
      </p>
      <button
        type="submit"
        disabled={busy}
        className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 font-bold text-white disabled:opacity-50"
      >
        {busy ? 'Guardando…' : 'Guardar cobro en tiendas'}
      </button>
      <p role="status" className="font-bold text-[#103D40]">
        {result}
      </p>
    </form>
  );
}
