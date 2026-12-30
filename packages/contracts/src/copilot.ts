/** Lo que el copiloto propone hacer; nada se guarda hasta que la persona lo confirma */
export interface CopilotProposal {
  id: string;
  items: Array<{ title: string; lines: string[] }>;
  status: 'pendiente' | 'haciendo' | 'hecha' | 'cancelada' | 'vencida';
}

export interface CopilotMessage {
  id: string;
  from: 'persona' | 'copiloto';
  text: string;
  at: string;
  proposal?: CopilotProposal;
}

export interface CopilotState {
  /** false = no hay créditos ni clave de IA */
  available: boolean;
  messages: CopilotMessage[];
}

export const COPILOT_TEXT_MAX = 2000;
