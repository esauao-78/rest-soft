'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Send, Sparkles } from 'lucide-react';
import {
  COPILOT_TEXT_MAX,
  resolveMemberAllowedViews,
  type CopilotProposal,
  type CopilotState,
} from '@mesa-norte/contracts';
import { useBranchSession } from '@/components/suite/hooks';
import { BUTTON, HEADER_LINK, Notice, SuiteShell } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

const IDEAS = [
  '¿Cuál es mi platillo más rentable?',
  '¿Cómo voy hoy y qué me falta comprar?',
  'Quiero crear un producto nuevo',
  'Prepara una campaña para los clientes que no han vuelto',
];

const STATUS: Record<Exclude<CopilotProposal['status'], 'pendiente'>, string> = {
  haciendo: 'Guardando…',
  hecha: 'Confirmado',
  cancelada: 'Cancelado, no se hizo ningún cambio',
  vencida: 'Venció sin confirmarse',
};

export default function CopilotoPage() {
  const { branchId, label, session, error: sessionError } = useBranchSession();
  const [state, setState] = useState<CopilotState | null>(null);
  const [text, setText] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const allowed =
    !session || resolveMemberAllowedViews(session.role, session.allowedViews).includes('copiloto');

  const run = async (action: () => Promise<CopilotState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo salió mal. Intenta de nuevo.');
      return false;
    } finally {
      setBusy(false);
      setAsked(null);
    }
  };

  useEffect(() => {
    if (!branchId || !allowed) return;
    let active = true;
    apiClient.getCopilot(branchId).then(
      (res) => active && setState(res),
      (err: unknown) =>
        active && setError(err instanceof Error ? err.message : 'No se pudo abrir el copiloto.'),
    );
    return () => {
      active = false;
    };
  }, [branchId, allowed]);

  const messages = state?.messages ?? [];
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, asked]);

  const ask = async (question: string) => {
    const clean = question.trim();
    if (!clean || busy || !branchId) return;
    setText('');
    setAsked(clean);
    if (!(await run(() => apiClient.askCopilot(branchId, clean)))) setText(clean);
  };

  return (
    <SuiteShell
      title="Copiloto"
      label={label}
      actions={
        messages.length > 0 && branchId ? (
          <button
            type="button"
            disabled={busy}
            className={HEADER_LINK}
            onClick={() => void run(() => apiClient.clearCopilot(branchId))}
          >
            Nueva conversación
          </button>
        ) : undefined
      }
    >
      {sessionError && <Notice kind="error">{sessionError}</Notice>}
      {!allowed && (
        <Notice kind="warn">
          El copiloto no está activado para tu cuenta. Pide al dueño que lo active en Equipo y
          accesos.
        </Notice>
      )}
      {allowed && state && !state.available && (
        <Notice kind="warn">
          El copiloto necesita créditos o una clave de IA.{' '}
          <Link href="/operacion/whatsapp-ia?ver=asistente" className="font-semibold underline">
            Agregar clave
          </Link>
        </Notice>
      )}

      {allowed && state && branchId && (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          {messages.length === 0 && !asked && (
            <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Sparkles className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                ¿En qué te ayudo?
              </h2>
              <p className="text-sm text-[#48606A]">
                Contesto con los datos de tu negocio y preparo cambios. Nada se guarda hasta que lo
                confirmas.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    disabled={busy}
                    onClick={() => void ask(idea)}
                    className="min-h-[44px] rounded-lg border border-[#DFE5E8] px-3 py-2 text-left text-sm font-medium hover:border-[#103D40]"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </section>
          )}

          <ol aria-live="polite" className="space-y-3">
            {messages.map((m) => (
              <li
                key={m.id}
                className={`flex ${m.from === 'persona' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] space-y-3 rounded-2xl px-4 py-3 text-sm ${
                    m.from === 'persona'
                      ? 'bg-[#103D40] text-white'
                      : 'border border-[#DFE5E8] bg-white'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.text.replace(/\*/g, '')}</p>
                  {m.proposal && (
                    <ProposalCard
                      proposal={m.proposal}
                      busy={busy}
                      onDecide={(accept) =>
                        void run(() => apiClient.decideCopilot(branchId, m.proposal!.id, accept))
                      }
                    />
                  )}
                </div>
              </li>
            ))}
            {asked && (
              <li className="flex justify-end">
                <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-[#103D40] px-4 py-3 text-sm text-white">
                  {asked}
                </p>
              </li>
            )}
            {asked && (
              <li className="text-sm text-[#48606A]" role="status">
                Revisando tus datos…
              </li>
            )}
          </ol>

          {error && (
            <Notice kind="error" onClose={() => setError(null)}>
              {error}
            </Notice>
          )}

          <form
            className="sticky bottom-0 flex items-end gap-2 bg-[#F6F7F9] py-3"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
          >
            <textarea
              aria-label="Mensaje para el copiloto"
              rows={2}
              maxLength={COPILOT_TEXT_MAX}
              placeholder="Pregunta o pide un cambio…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(text);
                }
              }}
              className="min-w-0 flex-1 resize-none rounded-lg border border-[#C3CDD2] bg-white p-3 text-base sm:text-sm"
            />
            <button type="submit" disabled={busy || !text.trim()} className={BUTTON.primary}>
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Enviar</span>
            </button>
            <div ref={end} />
          </form>
        </div>
      )}
      {allowed && !state && !error && !sessionError && (
        <p className="p-8 text-center text-sm text-[#48606A]">Abriendo el copiloto…</p>
      )}
      {allowed && !state && error && <Notice kind="error">{error}</Notice>}
    </SuiteShell>
  );
}

function ProposalCard({
  proposal,
  busy,
  onDecide,
}: {
  proposal: CopilotProposal;
  busy: boolean;
  onDecide: (accept: boolean) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl bg-[#F6F7F9] p-3">
      {proposal.items.map((item, index) => (
        <div key={index}>
          <h3 className="font-bold">{item.title}</h3>
          <ul className="mt-1 space-y-1 text-[#48606A]">
            {item.lines.map((line, i) => (
              <li key={i} className="whitespace-pre-wrap break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {proposal.status === 'pendiente' ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            className={BUTTON.primary}
            onClick={() => onDecide(true)}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            Confirmar
          </button>
          <button
            type="button"
            disabled={busy}
            className={BUTTON.plain}
            onClick={() => onDecide(false)}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <p className="text-xs font-semibold text-[#48606A]">{STATUS[proposal.status]}</p>
      )}
    </div>
  );
}
