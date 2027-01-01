import type { Candle } from '../types.ts';
import { istDate } from '../market/time.ts';
import { atr } from '../lib/indicators.ts';

const IST_OFFSET_MS = 5.5 * 3600_000;

/** Today's completed 1-minute candles (the minute still forming is left out). */
export function closedToday(candles: Candle[], now: number): Candle[] {
  const current = Math.floor(now / 60_000) * 60_000;
  const day = istDate(now);
  return candles.filter((c) => c.t < current && istDate(c.t) === day);
}

/** Group 1-minute candles into `minutes`-minute candles lined up with the NSE clock (09:15, 09:30, ...). */
export function aggregate(candles: Candle[], minutes: number): Candle[] {
  const size = minutes * 60_000;
  const out: Candle[] = [];
  for (const c of candles) {
    const bucket = Math.floor((c.t + IST_OFFSET_MS) / size) * size - IST_OFFSET_MS;
    const last = out[out.length - 1];
    if (last && last.t === bucket) {
      last.h = Math.max(last.h, c.h);
      last.l = Math.min(last.l, c.l);
      last.c = c.c;
      last.v += c.v;
    } else out.push({ t: bucket, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
  }
  return out;
}

/** ATR on a 5-minute chart; with less than 35 minutes of data, the 1-minute ATR scaled up. */
export function atr5(done: Candle[]): number | undefined {
  const five = aggregate(done, 5);
  if (five.length >= 7) return atr(five, Math.min(14, five.length - 1));
  const one = atr(done, Math.min(14, done.length - 1));
  return one === undefined || done.length < 6 ? undefined : one * Math.sqrt(5);
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const pct = (a: number, b: number) => (b === 0 ? 0 : ((a - b) / b) * 100);

/** Median of a list (0 for an empty list). */
export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Epoch ms of the end (15:30 IST) of the trading day `n` weekdays after `ts` (n = 0: the same day). Holidays are not known. */
export function weekdaysAhead(ts: number, n: number, hhmm = '15:30'): number {
  const [h, m] = hhmm.split(':').map(Number);
  let d = new Date(ts + IST_OFFSET_MS);
  d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const isWeekend = (x: Date) => x.getUTCDay() === 0 || x.getUTCDay() === 6;
  while (isWeekend(d)) d = new Date(d.getTime() + 86_400_000);
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + 86_400_000);
    if (!isWeekend(d)) left--;
  }
  return d.getTime() + (h * 60 + m) * 60_000 - IST_OFFSET_MS;
}
