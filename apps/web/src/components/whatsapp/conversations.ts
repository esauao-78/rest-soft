import type { WhatsAppConversation } from '@mesa-norte/contracts';

/** El asistente está en pausa y nadie del equipo ha contestado lo último que escribió el cliente */
export function needsPerson(conv: WhatsAppConversation): boolean {
  if (!conv.botPaused) return false;
  const last = [...conv.messages].reverse().find((m) => m.sender !== 'bot');
  return last?.sender === 'customer';
}

/** Primero quien espera a una persona; después, lo más reciente */
export function sortInbox(conversations: WhatsAppConversation[]): WhatsAppConversation[] {
  return [...conversations].sort(
    (a, b) =>
      Number(needsPerson(b)) - Number(needsPerson(a)) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

export const phoneLabel = (phone: string) =>
  phone.startsWith('oculto:') ? 'Número oculto por el cliente' : phone;
