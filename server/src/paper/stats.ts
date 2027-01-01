import type { Idea } from '../ideas/types.ts';
import { SETUPS } from '../ideas/types.ts';

export interface Summary {
  trades: number;
  wins: number;
  losses: number;
  /** % of trades that made money after charges */
  winRate: number;
  /** ₹ after all charges */
  net: number;
  charges: number;
  avgWin: number;
  avgLoss: number;
  /** Money won / money lost. Above 1 = making money */
  profitFactor: number | null;
  /** Average result per trade in R (1R = the planned risk). Above 0 = an edge so far */
  expectancyR: number;
  /** Deepest fall from a high point of the running total (₹) */
  maxDrawdown: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function summarise(trades: Idea[]): Summary {
  const nets = trades.map((t) => t.netPnl ?? 0);
  const wins = nets.filter((x) => x > 0);
  const losses = nets.filter((x) => x <= 0);
  const won = wins.reduce((s, x) => s + x, 0);
  const lost = -losses.reduce((s, x) => s + x, 0);
  let run = 0;
  let peak = 0;
  let dd = 0;
  for (const t of [...trades].sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0))) {
    run += t.netPnl ?? 0;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? r2((wins.length / trades.length) * 100) : 0,
    net: r2(won - lost),
    charges: r2(trades.reduce((s, t) => s + (t.charges ?? 0), 0)),
    avgWin: wins.length ? r2(won / wins.length) : 0,
    avgLoss: losses.length ? r2(-lost / losses.length) : 0,
    profitFactor: lost > 0 ? r2(won / lost) : wins.length ? null : 0,
    expectancyR: trades.length ? r2(trades.reduce((s, t) => s + (t.r ?? 0), 0) / trades.length) : 0,
    maxDrawdown: r2(dd),
  };
}

export interface Report {
  all: Summary;
  best: Summary;
  intraday: Summary;
  swing: Summary;
  bySetup: Array<Summary & { setup: string; name: string }>;
  byDay: Array<{ day: string; trades: number; net: number }>;
  /** Running total after each closed trade, oldest first */
  equity: Array<{ ts: number; total: number }>;
}

export function report(closed: Idea[]): Report {
  const bySetup = Object.entries(SETUPS)
    .map(([setup, s]) => ({ setup, name: s.name, ...summarise(closed.filter((t) => t.setup === setup)) }))
    .filter((s) => s.trades > 0)
    .sort((a, b) => b.net - a.net);
  const days = new Map<string, { trades: number; net: number }>();
  for (const t of closed) {
    const d = new Date((t.exitTs ?? t.createdAt) + 5.5 * 3600_000).toISOString().slice(0, 10);
    const e = days.get(d) ?? { trades: 0, net: 0 };
    e.trades++;
    e.net = r2(e.net + (t.netPnl ?? 0));
    days.set(d, e);
  }
  let total = 0;
  const equity = [...closed].sort((a, b) => (a.exitTs ?? 0) - (b.exitTs ?? 0)).map((t) => ({ ts: t.exitTs ?? 0, total: r2((total += t.netPnl ?? 0)) }));
  return {
    all: summarise(closed),
    best: summarise(closed.filter((t) => t.best)),
    intraday: summarise(closed.filter((t) => t.kind === 'intraday')),
    swing: summarise(closed.filter((t) => t.kind === 'swing')),
    bySetup,
    byDay: [...days.entries()].map(([day, v]) => ({ day, ...v })).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 60),
    equity,
  };
}
