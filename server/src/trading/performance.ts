import type { TradeRow } from '../db/db.ts';

export interface PerfTotals {
  trades: number;
  wins: number;
  losses: number;
  /** Percent of trades that made money after charges */
  winRate: number;
  /** Profit or loss after charges */
  net: number;
  /** Profit or loss before charges */
  gross: number;
  charges: number;
  avgWin: number;
  avgLoss: number;
  bestTrade: number;
  worstTrade: number;
}

export interface PerfDay extends PerfTotals { day: string }

export interface Performance {
  mode: string;
  from?: string;
  totals: PerfTotals;
  /** Newest day first */
  days: PerfDay[];
  /** Days that ended in profit / in loss */
  greenDays: number;
  redDays: number;
  /** Newest trade first */
  trades: TradeRow[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function totalsOf(trades: TradeRow[]): PerfTotals {
  const wins = trades.filter((t) => t.net_pnl > 0);
  const losses = trades.filter((t) => t.net_pnl <= 0);
  const net = trades.reduce((s, t) => s + t.net_pnl, 0);
  const charges = trades.reduce((s, t) => s + t.charges, 0);
  const sum = (a: TradeRow[]) => a.reduce((s, t) => s + t.net_pnl, 0);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? Math.round((wins.length / trades.length) * 1000) / 10 : 0,
    net: r2(net),
    gross: r2(net + charges),
    charges: r2(charges),
    avgWin: wins.length ? r2(sum(wins) / wins.length) : 0,
    avgLoss: losses.length ? r2(sum(losses) / losses.length) : 0,
    bestTrade: trades.length ? r2(Math.max(...trades.map((t) => t.net_pnl))) : 0,
    worstTrade: trades.length ? r2(Math.min(...trades.map((t) => t.net_pnl))) : 0,
  };
}

/**
 * Results of finished trades of one mode ('paper' or 'real'), optionally only from a day (YYYY-MM-DD) on.
 * Paper and real are never mixed, so paper results can't make real results look better.
 */
export function performance(all: TradeRow[], mode: string, from?: string): Performance {
  const trades = all
    .filter((t) => t.mode === mode && (!from || t.day >= from))
    .sort((a, b) => b.exit_ts - a.exit_ts);
  const byDay = new Map<string, TradeRow[]>();
  for (const t of trades) {
    const list = byDay.get(t.day) ?? [];
    list.push(t);
    byDay.set(t.day, list);
  }
  const days = [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, list]) => ({ day, ...totalsOf(list) }));
  return {
    mode,
    from,
    totals: totalsOf(trades),
    days,
    greenDays: days.filter((d) => d.net > 0).length,
    redDays: days.filter((d) => d.net <= 0).length,
    trades,
  };
}
