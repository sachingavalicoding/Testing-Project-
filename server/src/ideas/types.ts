import type { NewsItem } from '../news/news.ts';

export type IdeaKind = 'intraday' | 'swing';
export type Side = 'long' | 'short';

/**
 * waiting: price has not reached the entry yet. open: taken on paper.
 * won / lost: hit the target / the stop. timeout: closed at the time limit (intraday 15:15, swing day 10).
 * expired: never reached the entry in time, or the idea broke before the entry. missed: price jumped past the entry (not chased).
 */
export type IdeaStatus = 'waiting' | 'open' | 'won' | 'lost' | 'timeout' | 'expired' | 'missed';

export const SETUPS = {
  orb: { name: 'Opening range breakout', kind: 'intraday' },
  orb_down: { name: 'Opening range breakdown', kind: 'intraday' },
  vwap_pullback: { name: 'VWAP pullback in uptrend', kind: 'intraday' },
  vwap_rejection: { name: 'VWAP rejection in downtrend', kind: 'intraday' },
  pdh_break: { name: "Yesterday's high breakout", kind: 'intraday' },
  pdl_break: { name: "Yesterday's low breakdown", kind: 'intraday' },
  breakout_20d: { name: '20-day high breakout', kind: 'swing' },
  pullback_ema20: { name: 'Pullback to 20-day average in uptrend', kind: 'swing' },
} as const;
export type SetupId = keyof typeof SETUPS;

export interface ScorePart {
  label: string;
  points: number;
  max: number;
  note: string;
}

export interface IdeaNews {
  /** Rough mood of the last 3 days of headlines: below 0 bad, above 0 good */
  mood: number;
  /** What kind of news it is, in words (results, order win, upgrade...), when one stands out */
  catalyst?: { label: string; title: string };
  resultsSoon: boolean;
  items: NewsItem[];
  /** false when the news service could not be reached */
  available: boolean;
}

/** One trade idea. Every idea is also taken on paper by itself, so the same record holds the paper trade. */
export interface Idea {
  id: string;
  /** IST date the idea was made */
  day: string;
  createdAt: number;
  kind: IdeaKind;
  side: Side;
  symbol: string;
  setup: SetupId;
  /** The price that triggers the entry (buy above it for a long, sell below it for a short) */
  entry: number;
  stop: number;
  target: number;
  /** Reward to risk, in price */
  rr: number;
  /** Paper size: from the risk per trade and the stop */
  qty: number;
  /** Loss at the stop, charges included (₹) */
  riskRs: number;
  /** Gain at the target, charges included (₹) */
  rewardRs: number;
  score: number;
  scoreParts: ScorePart[];
  /** Plain-words reasons */
  reasons: string[];
  /** When the idea is wrong */
  invalidIf: string[];
  news: IdeaNews;
  /** Last moment the entry may trigger (epoch ms) */
  validUntil: number;
  /** Intraday: 0 (same day, out by 15:15). Swing: up to 10 trading days */
  maxHoldDays: number;
  status: IdeaStatus;
  /** It was the app's #1 idea at some point before it was taken */
  best: boolean;
  /** Made from demo (mock) prices: kept apart from real results */
  demo: boolean;
  // ---- paper trade
  /** Taken by hand with the Paper trade button (at the live price, not at the entry) */
  manual?: boolean;
  fillPrice?: number;
  fillTs?: number;
  exitPrice?: number;
  exitTs?: number;
  exitReason?: string;
  charges?: number;
  netPnl?: number;
  /** Result in R: net P&L divided by the planned risk */
  r?: number;
  /** Trading days the swing trade has been held (counted on days with prices) */
  daysHeld?: number;
  lastDay?: string;
  /** Latest price while waiting or open (not saved as history) */
  ltp?: number;
  /** Open profit or loss before charges */
  openPnl?: number;
}

export interface DailyCtx {
  prevHigh: number;
  prevLow: number;
  prevClose: number;
  /** Average daily volume of the last 20 days */
  avgVolume: number;
  /** Daily ATR 14 */
  atr: number;
}
