import type { Candle } from '../types.ts';
import { atr, ema, rsi } from '../lib/indicators.ts';
import { roundToTick, TICK } from '../lib/ticks.ts';
import { part, type Candidate } from './candidate.ts';
import type { SetupId } from './types.ts';
import { clamp, pct } from './util.ts';

export interface SwingInput {
  symbol: string;
  /** Daily candles, oldest first. The last one is the latest finished day (today's, once the market has closed) */
  days: Candle[];
  /** Median 20-day % return of the Nifty 100 shares */
  market20: number;
}

/** A swing trade is held at most this many trading days. */
export const SWING_MAX_DAYS = 10;
const MIN_STOP_PCT = 1.5;
const MAX_STOP_PCT = 7;
const R_MULT = 2;
const fmt = (n: number) => n.toFixed(2);

/** 20-day return of a share in % (undefined with too little history). */
export function ret20(days: Candle[]): number | undefined {
  if (days.length < 21) return undefined;
  return pct(days[days.length - 1].c, days[days.length - 21].c);
}

/**
 * Swing ideas (long only: shares bought for delivery, held up to 10 trading days). The entry is a buy-stop just above the
 * last day's high, so the trade only starts if the next days confirm the move.
 */
export function findSwing({ symbol, days, market20 }: SwingInput): Candidate[] {
  if (days.length < 60) return [];
  const closes = days.map((d) => d.c);
  const n = closes.length - 1;
  const last = days[n];
  const e20s = ema(closes, 20);
  const e50s = ema(closes, 50);
  const e20 = e20s[n];
  const e50 = e50s[n];
  const e50Rising = e50 > e50s[n - 10];
  const a = atr(days.slice(-40), 14);
  const r = rsi(closes.slice(-60), 14);
  if (!a || r === undefined) return [];
  const vols = days.slice(-21, -1).map((d) => d.v);
  const avgVol = vols.reduce((s, x) => s + x, 0) / vols.length;
  const volRatio = avgVol > 0 ? last.v / avgVol : 1;
  const myRet = ret20(days) ?? 0;
  const rs = myRet - market20;
  const rangePos = last.h > last.l ? (last.c - last.l) / (last.h - last.l) : 0.5;

  const out: Candidate[] = [];
  const add = (setup: SetupId, rawStop: number, why: string[], invalid: string[], extraPts: number, extraNote: string) => {
    const entry = roundToTick(last.h + TICK, 'up');
    let dist = entry - rawStop;
    if (dist < a) dist = a;
    if (dist > 2.5 * a) dist = 2.5 * a;
    const stop = roundToTick(entry - dist, 'down');
    const stopPct = ((entry - stop) / entry) * 100;
    if (stopPct < MIN_STOP_PCT || stopPct > MAX_STOP_PCT) return;
    const target = roundToTick(entry + R_MULT * (entry - stop), 'up');
    const trendPts = (e20 > e50 ? 10 : 0) + (last.c > e50 ? 10 : 0) + (e50Rising ? 10 : 0);
    out.push({
      kind: 'swing', side: 'long', symbol, setup, entry, stop, target, ltp: last.c,
      reasons: [...why, `20-day return ${myRet.toFixed(1)}% against the market's ${market20.toFixed(1)}%`],
      invalidIf: [
        `Price closes under the stop ${fmt(stop)}: exit`,
        `Not above ${fmt(entry)} within 3 trading days: the idea lapses`,
        `Still open after ${SWING_MAX_DAYS} trading days: it is closed at the market price`,
        ...invalid,
      ],
      parts: [
        part('Trend', trendPts, 30, `${e20 > e50 ? '20-day average above 50-day' : '20-day average under 50-day'}, ${last.c > e50 ? 'price above' : 'price under'} the 50-day average, 50-day average ${e50Rising ? 'rising' : 'not rising'}`),
        part('Volume / setup', extraPts, 15, extraNote),
        part('Strength vs market', clamp(rs / 6, 0, 1) * 15, 15, `${rs >= 0 ? '+' : ''}${rs.toFixed(1)}% against the market over 20 days`),
        part('Plan quality', (stopPct <= 4 ? 10 : 6) + (rangePos >= 0.6 ? 5 : 2), 15, `stop ${stopPct.toFixed(1)}% away, closed in the ${rangePos >= 0.6 ? 'upper' : 'lower'} part of the day's range`),
      ],
    });
  };

  // 1. 20-day high breakout on volume, in an uptrend
  const prior20High = Math.max(...days.slice(-21, -1).map((d) => d.h));
  if (last.c >= prior20High * 0.995 && last.c > e50 && e20 > e50 && volRatio >= 1.3 && rangePos >= 0.5 && r < 78) {
    const low5 = Math.min(...days.slice(-5).map((d) => d.l));
    add('breakout_20d', Math.max(low5 - TICK, last.h - 2 * a),
      [`Closed at a 20-day high (${fmt(prior20High)} was the top) on ${volRatio.toFixed(1)}x normal volume`, `Uptrend: 20-day average above the 50-day`],
      [`Price falls back under the old high ${fmt(prior20High)} and closes there`],
      clamp((volRatio - 1) / 1.5, 0, 1) * 15, `last day's volume ${volRatio.toFixed(1)}x the 20-day average`);
  }

  // 2. Pullback to the 20-day average in an uptrend, then a green day
  const low3 = Math.min(...days.slice(-3).map((d) => d.l));
  const prevDay = days[n - 1];
  if (e20 > e50 && e50Rising && last.c > e50 && low3 <= e20 * 1.01 && low3 >= e50 * 0.99 && r >= 40 && r <= 62 && last.c > last.o && last.c > prevDay.c) {
    add('pullback_ema20', low3 - TICK,
      [`Uptrend pulled back to the 20-day average (${fmt(e20)}) and bounced`, `Green day: buyers stepped in at support (RSI ${r.toFixed(0)}, not overheated)`],
      [`Price closes under the 50-day average ${fmt(e50)}`],
      clamp(volRatio / 1.5, 0, 1) * 8 + (r <= 55 ? 7 : 4), `RSI ${r.toFixed(0)}, last day's volume ${volRatio.toFixed(1)}x average`);
  }
  return out;
}
