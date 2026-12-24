'use client';

import type { AiAccountState, AiProviderId } from '@mesa-norte/contracts';
import { AiKeyList } from './AiKeyList';

function statusText(account: AiAccountState): string {
  if (account.simulated) return 'Modo de prueba local: respuestas de ejemplo, sin IA real.';
  if (account.activeSource === 'restia') return 'La IA está usando los créditos de tu plan.';
  if (account.activeSource === 'propia') return 'La IA está usando tus propias claves.';
  return 'La IA está detenida: agrega una clave de OpenRouter o Anthropic para continuar. Mientras tanto, los mensajes pasan a una persona.';
}

export function AiAccountCard({
  account,
  onSaveKey,
}: {
  account: AiAccountState;
  onSaveKey: (provider: AiProviderId, key: string | null) => Promise<void>;
}) {
  const { creditsUsed, creditsQuota } = account;
  const percent = creditsQuota > 0 ? Math.min(100, (creditsUsed / creditsQuota) * 100) : 0;
  return (
    <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-12">
      <div className="space-y-2">
        <h2 className="text-sm font-extrabold">Créditos y claves de IA</h2>
        <p
          className={`text-sm font-bold ${account.activeSource || account.simulated ? 'text-[#103D40]' : 'text-[#B42318]'}`}
        >
          {statusText(account)}
        </p>
        <p className="text-xs text-[#48606A]">
          {creditsQuota > 0
            ? `Créditos del mes: ${creditsUsed} de ${creditsQuota} usados. Un crédito es una respuesta de la IA.`
            : 'Tu plan no incluye créditos de IA.'}
        </p>
        {creditsQuota > 0 && (
          <div
            role="progressbar"
            aria-label="Créditos de IA usados"
            aria-valuemin={0}
            aria-valuemax={creditsQuota}
            aria-valuenow={Math.min(creditsUsed, creditsQuota)}
            className="h-2 overflow-hidden rounded-full bg-[#DFE5E8]"
          >
            <div className="h-full bg-[#103D40]" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      <p className="text-xs text-[#48606A]">
        Al terminarse los créditos, la IA sigue con tus claves y el proveedor te cobra
        directamente, hasta el presupuesto mensual que definas. Solo el Dueño puede cambiarlas.
      </p>
      <AiKeyList keys={account.keys} onSave={onSaveKey} />
    </section>
  );
}
