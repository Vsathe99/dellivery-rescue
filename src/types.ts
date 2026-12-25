export type Language = "en" | "hi" | "hinglish" | "ta";
export type Slot = "morning" | "afternoon" | "evening";
export type Action =
  "reattempt" | "address" | "payment-mode" | "rto" | "opt-out";
export type Fields = Record<string, string>;
export type Ndr = {
  awb: string;
  ndr_id: string;
  reason_code: string;
  brand: string;
  customer: { preferred_language?: string | null; phone?: string };
  address: Fields;
  attempted_at?: string;
  cod_amount?: number;
};
export type Shipment = {
  awb: string;
  status: string;
  opted_out: boolean;
  payment_mode: string;
  address: Fields;
  next_attempt?: { date: string; slot: string } | null;
  timeline?: { event: string; detail?: string }[];
};
export type Proposal = { id: string; action: Action; body: Fields; at: number };
export type Operation = Proposal & {
  sent: boolean;
  attempts: number;
  before?: string;
  retryAt?: number;
  reconcileOnly?: boolean;
};
export type Phase =
  | "waiting"
  | "collect"
  | "confirm"
  | "writing"
  | "done"
  | "closed"
  | "suppressed";
export type Conversation = {
  id: string;
  tenant: string;
  contact: string;
  key: string;
  awb: string;
  ndr: string;
  item?: string;
  amount?: number;
  booked?: Fields;
  preference?: { date?: string; slot?: Slot; at: number };
  memory?: { query: string; response: string }[];
  modelStatus?: string;
  suggestedReason?: string;
  recapAt?: number;
  brand: string;
  reason: string;
  lang: Language;
  address: Fields;
  payment: string;
  phase: Phase;
  started: number;
  inbound: number;
  reminded: boolean;
  draft: Fields;
  intent?: Action;
  proposal?: Proposal;
  op?: Operation;
  opt?: Operation;
  why: string;
  causes: string[];
  result?: Action;
  follow?: Fields;
  misses: number;
  last: string;
  opener: string;
  verifiedPin?: string;
  hold?: boolean;
};
export class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
export const clock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
export const reply = (text: string) => ({ messages: text ? [{ text }] : [] });
