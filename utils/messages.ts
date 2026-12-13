export interface AskItem {
  key: string;
  question: string;
  options: string[];
  multi: boolean;
}

export interface AnswerPayload {
  key: string;
  ok: boolean;
  indices?: number[];
  raw?: string;
  error?: string;
}

export interface Status {
  queue: number;
  busy: boolean;
  lastError?: string;
  blockedUntil?: number;
  answered: number;
}

export type ToBackground =
  | { type: 'ask'; items: AskItem[] }
  | { type: 'forget'; keys: string[] }
  | { type: 'status' }
  | { type: 'clear-cache' };

export type ToContent =
  | { type: 'answer'; answer: AnswerPayload }
  | { type: 'status'; text: string }
  | { type: 'reset' };
