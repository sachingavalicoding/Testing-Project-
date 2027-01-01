export interface NewsItem { title: string; link: string; source: string; ts: number }
export interface ScorePart { label: string; points: number; max: number; note: string }
export type IdeaStatus = 'waiting' | 'open' | 'won' | 'lost' | 'timeout' | 'expired' | 'missed';
export interface Idea {
  id: string; day: string; createdAt: number; kind: 'intraday' | 'swing'; side: 'long' | 'short'; symbol: string; setup: string;
  entry: number; stop: number; target: number; rr: number; qty: number; riskRs: number; rewardRs: number;
  score: number; scoreParts: ScorePart[]; reasons: string[]; invalidIf: string[];
  news: { mood: number; catalyst?: { label: string; title: string }; resultsSoon: boolean; items: NewsItem[]; available: boolean };
  validUntil: number; maxHoldDays: number; status: IdeaStatus; best: boolean; demo: boolean;
  fillPrice?: number; fillTs?: number; exitPrice?: number; exitTs?: number; exitReason?: string; charges?: number; netPnl?: number; r?: number;
  daysHeld?: number; ltp?: number; openPnl?: number;
}
export interface IdeasState {
  best: Idea | null; bestMinScore: number; intraday: Idea[]; swing: Idea[]; doneToday: Idea[]; marketPct: number;
  lastIntradayScan: number; lastSwingScan: number; historyLoaded: number; rejects: { symbol: string; setup: string; why: string }[]; demo: boolean;
}
export interface Summary {
  trades: number; wins: number; losses: number; winRate: number; net: number; charges: number; avgWin: number; avgLoss: number;
  profitFactor: number | null; expectancyR: number; maxDrawdown: number;
}
export interface Report {
  all: Summary; best: Summary; intraday: Summary; swing: Summary;
  bySetup: Array<Summary & { setup: string; name: string }>;
  byDay: Array<{ day: string; trades: number; net: number }>;
  equity: Array<{ ts: number; total: number }>;
}
export interface Paper { open: Idea[]; closed: Idea[]; report: Report; demo: boolean }
export interface Status {
  feed: string; feedError?: string; feedWanted?: 'upstox' | 'mock'; upstoxState: 'not_configured' | 'logged_out' | 'ok' | 'expired';
  marketOpen: boolean; paperOnly: true; quotes: number;
}
export interface Settings {
  capital: number; riskPerTrade: number; swingRiskPerTrade: number; intradayLeverage: number; minScore: number; bestMinScore: number; allowShorts: boolean; paperAuto: boolean;
}
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface EventRow { id: number; ts: number; level: string; message: string }

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error ?? r.statusText);
  return json as T;
}
export const get = <T,>(path: string) => send<T>('GET', path);
export const put = <T,>(path: string, body: unknown) => send<T>('PUT', path, body);

export const rupee = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const signed = (n: number) => `${n > 0 ? '+' : ''}${rupee(n)}`;
export const pnlColor = (n: number) => (n > 0 ? 'text-green-400' : n < 0 ? 'text-red-400' : 'text-slate-300');
export const time = (ts: number) => new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export const date = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
export const SETUP_NAMES: Record<string, string> = {
  orb: 'Opening range breakout', orb_down: 'Opening range breakdown', vwap_pullback: 'VWAP pullback in uptrend',
  vwap_rejection: 'VWAP rejection in downtrend', pdh_break: "Yesterday's high breakout", pdl_break: "Yesterday's low breakdown",
  breakout_20d: '20-day high breakout', pullback_ema20: 'Pullback to 20-day average in uptrend',
};
