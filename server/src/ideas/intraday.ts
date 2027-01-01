import type { Candle, Quote } from '../types.ts';
import { ema, vwap } from '../lib/indicators.ts';
import { roundToTick, TICK } from '../lib/ticks.ts';
import { istMinutes, MARKET_OPEN } from '../market/time.ts';
import { part, type Candidate } from './candidate.ts';
import type { DailyCtx, SetupId, Side } from './types.ts';
import { aggregate, atr5, clamp, closedToday, pct } from './util.ts';

export interface IntradayInput {
  q: Quote;
  /** All 1-minute candles we have for the share (today's are picked out) */
  candles: Candle[];
  daily?: DailyCtx;
  /** Median % change of the Nifty 100 shares today: the market's mood */
  marketPct: number;
  now: number;
  /** Demo prices: ignore the clock (the opening range is the first 15 minutes of data) */
  ignoreHours?: boolean;
}

/** New intraday ideas only between these times (IST minutes). Before 09:30 the opening range is not done; after 14:30 there is too little time left. */
export const INTRADAY_FROM = MARKET_OPEN + 15;
export const INTRADAY_UNTIL = 14 * 60 + 30;
/** Stops closer than this are noise, wider than this risk too much for one day (in % of price) */
const MIN_STOP_PCT = 0.3;
const MAX_STOP_PCT = 1.5;
/** The entry must be this close to the current price (%) to be a "now" idea */
const MAX_ENTRY_GAP_PCT = 0.6;
/** Do not chase a share that already moved this much today (%) */
const MAX_DAY_MOVE_PCT = 3.5;
const R_MULT = 2;

const fmt = (n: number) => n.toFixed(2);

/**
 * Looks for the intraday setups on one share right now. Each idea has a trigger entry, a stop under (over, for a short)
 * the structure it trades, and a target at 2R. Only real prices and volumes are used.
 */
export function findIntraday(input: IntradayInput): Candidate[] {
  const { q, daily, marketPct, now } = input;
  const mins = istMinutes(now);
  if (!input.ignoreHours && (mins < INTRADAY_FROM || mins > INTRADAY_UNTIL)) return [];
  const done = closedToday(input.candles, now);
  if (done.length < 20 || q.prevClose <= 0) return [];
  const a = atr5(done);
  if (!a) return [];

  const last = done[done.length - 1];
  const prev = done[done.length - 2];
  const closes = done.map((c) => c.c);
  const n = closes.length - 1;
  const v = vwap(done);
  if (v === undefined) return [];
  const e9 = ema(closes, 9)[n];
  const e21 = ema(closes, 21)[n];
  const five = aggregate(done, 5);
  const c5 = five.map((c) => c.c);
  const trend5 = c5.length >= 6 ? Math.sign(ema(c5, 9)[c5.length - 1] - ema(c5, 21)[c5.length - 1]) : 0;
  const dayPct = pct(q.ltp, q.prevClose);

  // Relative volume: today's volume so far against a normal day's volume by this time (rough: the day is treated as even).
  let relVol: number | undefined;
  if (daily && daily.avgVolume > 0 && !input.ignoreHours) {
    const frac = clamp((mins - MARKET_OPEN) / 375, 0.05, 1);
    relVol = q.volume / (daily.avgVolume * frac);
  }
  const recentVol = done.slice(-5).reduce((s, c) => s + c.v, 0) / 5;
  const earlier = done.slice(0, -5);
  const earlierVol = earlier.reduce((s, c) => s + c.v, 0) / Math.max(1, earlier.length);
  const surge = earlierVol > 0 ? recentVol / earlierVol : 1;

  // Opening range: 09:15 to 09:30 (or the first 15 minutes of demo data).
  const range = input.ignoreHours ? done.slice(0, 15) : done.filter((c) => istMinutes(c.t) >= MARKET_OPEN && istMinutes(c.t) < MARKET_OPEN + 15);
  const orh = range.length >= 10 ? Math.max(...range.map((c) => c.h)) : undefined;
  const orl = range.length >= 10 ? Math.min(...range.map((c) => c.l)) : undefined;

  const out: Candidate[] = [];
  const longOk = q.ltp > v && e9 > e21 && marketPct > -0.8 && dayPct <= MAX_DAY_MOVE_PCT;
  const shortOk = q.ltp < v && e9 < e21 && marketPct < 0.8 && dayPct >= -MAX_DAY_MOVE_PCT;

  const add = (setup: SetupId, side: Side, rawEntry: number, rawStop: number, why: string[], invalid: string[]) => {
    const dir = side === 'long' ? 1 : -1;
    const entry = roundToTick(rawEntry, side === 'long' ? 'up' : 'down');
    // Never closer than 1 ATR (normal noise), never farther than 2 ATR.
    let dist = (entry - rawStop) * dir;
    if (dist < a) dist = a;
    if (dist > 2 * a) return;
    const stop = roundToTick(entry - dir * dist, side === 'long' ? 'down' : 'up');
    const stopPct = (Math.abs(entry - stop) / entry) * 100;
    if (stopPct < MIN_STOP_PCT || stopPct > MAX_STOP_PCT) return;
    const gapPct = (Math.abs(entry - q.ltp) / q.ltp) * 100;
    if (gapPct > MAX_ENTRY_GAP_PCT) return;
    if ((entry - q.ltp) * dir < -0.25 * Math.abs(entry - stop)) return; // price already ran past the trigger
    const target = roundToTick(entry + dir * R_MULT * Math.abs(entry - stop), side === 'long' ? 'up' : 'down');

    const withTrend = side === 'long' ? 1 : -1;
    const trendPts = (q.ltp > v === (side === 'long') ? 10 : 0) + (e9 > e21 === (side === 'long') ? 8 : 0) + (trend5 === withTrend ? 7 : 0);
    const trendNote = [
      side === 'long' ? `above VWAP ${fmt(v)}` : `below VWAP ${fmt(v)}`,
      side === 'long' ? 'EMA 9 above EMA 21' : 'EMA 9 below EMA 21',
      trend5 === withTrend ? '5-minute trend agrees' : '5-minute trend does not agree yet',
    ].join(', ');
    const volPts = (relVol !== undefined ? clamp((relVol - 0.8) / 1.2, 0, 1) * 12 : 0) + clamp(surge - 1, 0, 1) * 8;
    const volNote = `${relVol !== undefined ? `today's volume ${relVol.toFixed(1)}x a normal day by this time, ` : ''}last 5 minutes ${surge.toFixed(1)}x the day's average`;
    const rs = side === 'long' ? dayPct - marketPct : marketPct - dayPct;
    const planPts = (stopPct >= 0.4 && stopPct <= 1 ? 8 : 4) + (gapPct <= 0.15 ? 7 : gapPct <= 0.35 ? 4 : 1);
    out.push({
      kind: 'intraday', side, symbol: q.symbol, setup, entry, stop, target, ltp: q.ltp,
      reasons: [...why, `Share ${dayPct >= 0 ? 'up' : 'down'} ${Math.abs(dayPct).toFixed(2)}% today, market (median Nifty 100 share) ${marketPct.toFixed(2)}%`],
      invalidIf: [
        `Price reaches the stop ${fmt(stop)} before the entry: skip it`,
        ...invalid,
        'Not triggered by 14:30: the idea lapses',
        'Still open at 15:15: it is closed at the market price',
      ],
      parts: [
        part('Trend', trendPts, 25, trendNote),
        part('Volume', volPts, 20, volNote),
        part('Strength vs market', clamp(rs / 1.5, 0, 1) * 15, 15, `${rs >= 0 ? '+' : ''}${rs.toFixed(2)}% against the market`),
        part('Plan quality', planPts, 15, `stop ${stopPct.toFixed(2)}% away, entry ${gapPct.toFixed(2)}% from the price now`),
      ],
    });
  };

  const low5 = Math.min(...done.slice(-5).map((c) => c.l));
  const high5 = Math.max(...done.slice(-5).map((c) => c.h));
  const low15 = Math.min(...done.slice(-15).map((c) => c.l));
  const high15 = Math.max(...done.slice(-15).map((c) => c.h));
  const e21at = v; // pullbacks are measured to VWAP

  // 1. Opening range breakout / breakdown
  if (orh !== undefined && orl !== undefined) {
    const mid = (orh + orl) / 2;
    if (longOk && last.c >= orh * 0.996 && last.c <= orh * 1.003) {
      const entry = (last.c > orh ? Math.max(orh, last.h) : orh) + TICK;
      add('orb', 'long', entry, Math.max(mid, entry - 1.5 * a) - TICK,
        [`Opening range 09:15-09:30 high is ${fmt(orh)}; price is pressing on it`, `Buy only if it trades above ${fmt(entry)}`],
        [`A 5-minute candle closes back under the opening range high ${fmt(orh)} after the entry`]);
    }
    if (shortOk && last.c <= orl * 1.004 && last.c >= orl * 0.997) {
      const entry = (last.c < orl ? Math.min(orl, last.l) : orl) - TICK;
      add('orb_down', 'short', entry, Math.min(mid, entry + 1.5 * a) + TICK,
        [`Opening range low is ${fmt(orl)}; price is pressing on it`, `Sell short only if it trades below ${fmt(entry)}`],
        [`A 5-minute candle closes back above the opening range low ${fmt(orl)} after the entry`]);
    }
  }

  // 2. VWAP pullback (long) / rejection (short) in a trend
  if (longOk && trend5 === 1 && low5 <= e21at * 1.0015 && low5 >= e21at * 0.997 && last.c > last.o && last.c > prev.h) {
    add('vwap_pullback', 'long', last.h + TICK, low5 - TICK,
      [`Uptrend: dipped to VWAP ${fmt(v)} and held`, `Green candle closed above the last candle's high: buyers are back`],
      [`A 1-minute candle closes under VWAP ${fmt(v)}`]);
  }
  if (shortOk && trend5 === -1 && high5 >= e21at * 0.9985 && high5 <= e21at * 1.003 && last.c < last.o && last.c < prev.l) {
    add('vwap_rejection', 'short', last.l - TICK, high5 + TICK,
      [`Downtrend: bounced up to VWAP ${fmt(v)} and was pushed back`, `Red candle closed under the last candle's low: sellers are back`],
      [`A 1-minute candle closes above VWAP ${fmt(v)}`]);
  }

  // 3. Yesterday's high breakout / low breakdown
  if (daily && (input.ignoreHours || mins >= MARKET_OPEN + 30)) {
    const pdh = daily.prevHigh;
    const pdl = daily.prevLow;
    if (longOk && dayPct > 0 && q.ltp >= pdh * 0.995 && q.ltp <= pdh * 1.002) {
      const entry = (q.ltp >= pdh ? Math.max(pdh, last.h) : pdh) + TICK;
      add('pdh_break', 'long', entry, Math.max(entry - 1.5 * a, low15 - TICK),
        [`Yesterday's high ${fmt(pdh)} is the level sellers defended; a clean break often runs`, `Buy only above ${fmt(entry)}`],
        [`Price falls back under yesterday's high ${fmt(pdh)} and stays there for 5 minutes`]);
    }
    if (shortOk && dayPct < 0 && q.ltp <= pdl * 1.005 && q.ltp >= pdl * 0.998) {
      const entry = (q.ltp <= pdl ? Math.min(pdl, last.l) : pdl) - TICK;
      add('pdl_break', 'short', entry, Math.min(entry + 1.5 * a, high15 + TICK),
        [`Yesterday's low ${fmt(pdl)} is the level buyers defended; a clean break often runs`, `Sell short only below ${fmt(entry)}`],
        [`Price climbs back above yesterday's low ${fmt(pdl)} and stays there for 5 minutes`]);
    }
  }
  return out;
}
