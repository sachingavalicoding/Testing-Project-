import type { Db } from './db/db.ts';

export interface AppSettings {
  /** Paper money each idea may use (swing: cash; intraday: cash times the intraday leverage) */
  capital: number;
  /** ₹ lost at the stop, charges included. Every idea is sized with this, so results compare fairly */
  riskPerTrade: number;
  /** Same for swing ideas. Delivery charges (0.1% STT each way, ₹20 brokerage per order, DP charge) need a bigger size to be worth it */
  swingRiskPerTrade: number;
  /** How many times the cash a broker lets you use intraday (Upstox gives about 5x on Nifty 100 shares) */
  intradayLeverage: number;
  /** Ideas under this score (out of 100) are not shown or taken */
  minScore: number;
  /** The #1 idea must have at least this score; otherwise the app says "no strong idea" */
  bestMinScore: number;
  /** Intraday short ideas (sell first, buy back the same day) */
  allowShorts: boolean;
  /** Take every idea on paper by itself */
  paperAuto: boolean;
}

const KEY = 'app_settings_v2';

export function defaultSettings(capital: number, riskPerTrade: number): AppSettings {
  return { capital, riskPerTrade, swingRiskPerTrade: Math.max(riskPerTrade, 500), intradayLeverage: 5, minScore: 55, bestMinScore: 65, allowShorts: true, paperAuto: true };
}

const RANGES: Record<Exclude<keyof AppSettings, 'allowShorts' | 'paperAuto'>, [number, number]> = {
  capital: [1000, 100_000_000],
  riskPerTrade: [10, 1_000_000],
  swingRiskPerTrade: [10, 1_000_000],
  intradayLeverage: [1, 5],
  minScore: [0, 100],
  bestMinScore: [0, 100],
};

/** Checks every value; throws with a plain message when one is wrong. */
export function validateSettings(input: unknown, base: AppSettings): AppSettings {
  if (!input || typeof input !== 'object') throw new Error('Settings must be an object');
  const x = { ...base, ...(input as Partial<AppSettings>) };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = x[k as keyof typeof RANGES];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${k} must be a number from ${lo} to ${hi}`);
  }
  if (typeof x.allowShorts !== 'boolean' || typeof x.paperAuto !== 'boolean') throw new Error('allowShorts and paperAuto must be true or false');
  if (x.riskPerTrade > x.capital || x.swingRiskPerTrade > x.capital) throw new Error('Risk per trade cannot be more than the capital');
  return {
    capital: x.capital, riskPerTrade: x.riskPerTrade, swingRiskPerTrade: x.swingRiskPerTrade, intradayLeverage: x.intradayLeverage, minScore: x.minScore,
    bestMinScore: x.bestMinScore, allowShorts: x.allowShorts, paperAuto: x.paperAuto,
  };
}

export function loadSettings(db: Db, defaults: AppSettings): AppSettings {
  const raw = db.getSetting(KEY);
  if (!raw) return defaults;
  try {
    return validateSettings(JSON.parse(raw), defaults);
  } catch {
    return defaults;
  }
}

export function saveSettings(db: Db, s: AppSettings): void {
  db.setSetting(KEY, JSON.stringify(s));
}
