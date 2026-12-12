import { describe, expect, it } from 'vitest';
import type { TradeRow } from '../src/db/db.ts';
import { performance } from '../src/trading/performance.ts';
import { Db } from '../src/db/db.ts';

function trade(day: string, mode: string, net: number, charges = 20, ts = 0): TradeRow {
  return {
    day, mode, symbol: 'TCS', qty: 1, entry_price: 100, exit_price: 100, entry_ts: ts, exit_ts: ts,
    pattern: 'p', entry_reason: 'in', exit_reason: 'out', charges, net_pnl: net,
  };
}

describe('performance', () => {
  const all = [
    trade('2026-12-10', 'paper', 100, 20, 1),
    trade('2026-12-10', 'paper', -50, 20, 2),
    trade('2026-12-11', 'paper', -30, 20, 3),
    trade('2026-12-11', 'real', 500, 20, 4),
  ];

  it('keeps paper and real apart', () => {
    expect(performance(all, 'paper').totals.trades).toBe(3);
    expect(performance(all, 'real').totals.trades).toBe(1);
    expect(performance(all, 'real').totals.net).toBe(500);
  });

  it('adds up wins, losses, charges and days', () => {
    const p = performance(all, 'paper');
    expect(p.totals).toMatchObject({ wins: 1, losses: 2, winRate: 33.3, net: 20, charges: 60, gross: 80, avgWin: 100, avgLoss: -40, bestTrade: 100, worstTrade: -50 });
    expect(p.days.map((d) => [d.day, d.net])).toEqual([['2026-12-11', -30], ['2026-12-10', 50]]);
    expect(p.greenDays).toBe(1);
    expect(p.redDays).toBe(1);
    expect(p.trades[0].exit_ts).toBe(3);
  });

  it('can start from a day', () => {
    expect(performance(all, 'paper', '2026-12-11').totals.trades).toBe(1);
  });

  it('is all zeros with no trades', () => {
    expect(performance([], 'real').totals).toMatchObject({ trades: 0, winRate: 0, net: 0 });
  });

  it('reads every trade from the database', () => {
    const db = new Db(':memory:');
    for (const t of all) db.addTrade(t);
    expect(db.tradesForMode('paper')).toHaveLength(3);
  });
});
