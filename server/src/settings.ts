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

export function defaultSettings(capital: number, riskPerTrade: number): AppSettings {
  return { capital, riskPerTrade, swingRiskPerTrade: Math.max(riskPerTrade, 500), intradayLeverage: 5, minScore: 55, bestMinScore: 65, allowShorts: true, paperAuto: true };
}

