'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, PauseCircle, PlayCircle, Send } from 'lucide-react';
import {
  BOT_RESUME_HOURS,
  formatMxn,
  type ConversationMessage,
  type WhatsAppConversation,
} from '@mesa-norte/contracts';
import { Badge, BUTTON, Notice } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { needsPerson, phoneLabel, sortInbox } from './conversations';

const time = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const SENDER: Record<ConversationMessage['sender'], string> = {
  customer: 'Cliente',
  bot: 'Asistente',
  human_agent: 'Tu equipo',
};

export function Inbox({
  branchId,
  conversations,
  botOn,
  onChanged,
}: {
  branchId: string;
  conversations: WhatsAppConversation[];
  /** El asistente está encendido para toda la sucursal */
  botOn: boolean;
  onChanged: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => sortInbox(conversations), [conversations]);
  const selected = sorted.find((c) => c.id === selectedId) ?? null;
  const lastMessageId = selected?.messages.at(-1)?.id;

  useEffect(() => {
    const box = end.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lastMessageId, selectedId]);

  const open = (id: string | null) => {
    setSelectedId(id);
    setDraft('');
    setError(null);
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo salió mal. Intenta de nuevo.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (sorted.length === 0) {
    return (
      <p className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
        Aún no hay conversaciones. Aparecen aquí cuando un cliente escribe a tu WhatsApp.
      </p>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <ul
        className={`divide-y divide-[#DFE5E8] overflow-y-auto rounded-xl border border-[#DFE5E8] bg-white lg:max-h-[38rem] ${selected ? 'hidden lg:block' : ''}`}
      >
        {sorted.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => open(c.id)}
              aria-current={c.id === selectedId}
              className={`w-full p-3.5 text-left ${c.id === selectedId ? 'bg-[#EAF3F3]' : 'hover:bg-[#F6F7F9]'}`}
            >
              <span className="flex items-center justify-between gap-2">
                <strong className="truncate text-sm">{c.customerName}</strong>
                {needsPerson(c) ? (
                  <Badge tone="error">Te espera</Badge>
                ) : c.botPaused ? (
                  <Badge tone="warn">Tu equipo</Badge>
                ) : (
                  <Badge tone={botOn ? 'ok' : 'muted'}>{botOn ? 'Asistente' : 'Sin asistente'}</Badge>
                )}
              </span>
              <span className="mt-1 block truncate text-sm text-[#48606A]">
                {c.messages.at(-1)?.content}
              </span>
              <span className="mt-0.5 block text-xs text-[#48606A]">
                {time(c.updatedAt)}
                {c.confirmedOrderFolio ? ` · Pedido ${c.confirmedOrderFolio}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <section
        className={`rounded-xl border border-[#DFE5E8] bg-white ${selected ? '' : 'hidden lg:block'}`}
      >
        {!selected ? (
          <p className="p-8 text-center text-sm text-[#48606A]">Elige una conversación.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] p-3.5">
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => open(null)}
                  aria-label="Volver a la lista"
                  className="-ml-2 p-2 lg:hidden"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold">{selected.customerName}</h2>
                  <p className="text-xs text-[#48606A]">
                    {phoneLabel(selected.customerPhone)}
                    {selected.draftCart.length > 0
                      ? ` · Pedido sin confirmar: ${formatMxn(selected.draftTotalCents ?? selected.draftSubtotalCents)}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                className={BUTTON.plain}
                onClick={() =>
                  void run(() =>
                    apiClient.toggleWhatsAppBotPause(branchId, selected.id, !selected.botPaused),
                  )
                }
              >
                {selected.botPaused ? (
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PauseCircle className="h-4 w-4" aria-hidden="true" />
                )}
                {selected.botPaused ? 'Que siga el asistente' : 'Atender yo'}
              </button>
            </div>

            <div className="max-h-[26rem] min-h-[14rem] space-y-2 overflow-y-auto bg-[#F6F7F9] p-3.5">
              {selected.messages.map((m) => (
                <div
                  key={m.id}
                  className={`w-fit max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm ${
                    m.direction === 'inbound'
                      ? 'border border-[#DFE5E8] bg-white'
                      : m.sender === 'human_agent'
                        ? 'ml-auto border border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                        : 'ml-auto bg-[#103D40] text-white'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  <p className="mt-1 text-xs opacity-80">
                    {SENDER[m.sender]} · {time(m.createdAt)}
                  </p>
                  {m.delivery === 'fallido' && (
                    <p className="mt-1 rounded bg-[#FFF2F2] px-2 py-1 text-xs font-semibold text-[#9B1C1C]">
                      No se envió. {m.deliveryDetail}
                    </p>
                  )}
                </div>
              ))}
              <div ref={end} />
            </div>

            <form
              className="space-y-2 border-t border-[#DFE5E8] p-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                const text = draft.trim();
                if (!text) return;
                void run(() =>
                  apiClient.sendWhatsAppHumanReply(branchId, selected.id, text),
                ).then((ok) => {
                  if (ok) setDraft('');
                });
              }}
            >
              {error && <Notice kind="error">{error}</Notice>}
              <div className="flex items-end gap-2">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={2}
                  maxLength={4000}
                  aria-label="Tu respuesta"
                  placeholder="Escribe tu respuesta"
                  className="min-w-0 flex-1 rounded-lg border border-[#C3CDD2] p-2.5 text-sm"
                />
                <button type="submit" disabled={busy || !draft.trim()} className={BUTTON.primary}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Enviar
                </button>
              </div>
              <p className="text-xs text-[#48606A]">
                Al contestar tú, el asistente se queda en pausa en esta conversación. Vuelve solo si
                pasan {BOT_RESUME_HOURS} horas sin respuesta de tu equipo.
              </p>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
