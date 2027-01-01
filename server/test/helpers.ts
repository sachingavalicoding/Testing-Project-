import type { Candle, Quote } from '../src/types.ts';
import type { Idea } from '../src/ideas/types.ts';

/** 09:15 IST on Tuesday 15 Dec 2026, in epoch ms */
export const OPEN = Date.parse('2026-12-15T09:15:00+05:30');
export const at = (hhmm: string, day = '2026-12-15') => Date.parse(`${day}T${hhmm}:00+05:30`);

/**
 * A clean opening range breakout day: 09:15-09:30 swings between 100 and 101, then price climbs steadily
 * to just under the range high (100.98 at 10:04) on rising volume.
 */
export function orbDay(): { candles: Candle[]; quote: Quote; now: number } {
  const candles: Candle[] = [];
  for (let k = 0; k < 50; k++) {
    const t = OPEN + k * 60_000;
    let c: number;
    let h: number;
    let l: number;
    if (k < 15) {
      c = 100.5 + (k % 2 ? 0.2 : -0.2);
      h = k === 5 ? 101 : c + 0.15;
      l = k === 10 ? 100 : c - 0.15;
    } else {
      c = 100.3 + ((k - 15) / 34) * 0.68 + (k % 2 ? 0.02 : -0.02);
      if (k === 49) c = 100.98;
      h = c + 0.1;
      l = c - 0.1;
    }
    candles.push({ t, o: c - 0.02, h, l, c, v: 1000 + k * 40 });
  }
  const now = OPEN + 50 * 60_000 + 10_000;
  const quote: Quote = { symbol: 'TEST', ltp: 100.98, prevClose: 100, open: 100.5, high: 101, low: 100, volume: 90_000, ts: now };
  return { candles, quote, now };
}

/** 80 days of slow uptrend, 20 quiet days under 130, then a breakout day closing at 131 on double volume. */
export function breakoutDays(): Candle[] {
  const out: Candle[] = [];
  const start = Date.parse('2026-08-03T09:15:00+05:30');
  let p = 100;
  for (let i = 0; i < 101; i++) {
    if (i < 80) p = 100 + i * 0.32 + (i % 3 === 0 ? -0.4 : 0.2);
    else if (i < 100) p = 127.5 + (i % 4) * 0.6;
    const last = i === 100;
    const c = last ? 131 : p;
    const o = last ? 129.2 : c - 0.2;
    out.push({ t: start + i * 86_400_000, o, h: last ? 131.5 : c + 0.9, l: last ? 129 : c - 0.9, c, v: last ? 200_000 : 100_000 });
  }
  return out;
}

export function idea(over: Partial<Idea> = {}): Idea {
  return {
    id: 'x', day: '2026-12-15', createdAt: at('10:00'), kind: 'intraday', side: 'long', symbol: 'TEST', setup: 'orb',
    entry: 100, stop: 99, target: 102, rr: 2, qty: 100, riskRs: 130, rewardRs: 170, score: 70, scoreParts: [], reasons: [], invalidIf: [],
    news: { mood: 0, resultsSoon: false, items: [], available: false }, validUntil: at('14:30'), maxHoldDays: 0,
    status: 'waiting', best: false, demo: false, ...over,
  };
}

export const quote = (ltp: number, ts: number, symbol = 'TEST'): Quote => ({ symbol, ltp, prevClose: 100, open: 100, high: ltp, low: ltp, volume: 1000, ts });
