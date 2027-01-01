import type { Quote } from '../types.ts';
import { netPnl } from '../lib/charges.ts';
import { inMarketHours, istDate, istMinutes, parseHHMM } from '../market/time.ts';
import type { Idea } from '../ideas/types.ts';
import { SWING_MAX_DAYS } from '../ideas/swing.ts';

export interface TrackOptions {
  /** Take ideas on paper (when false, ideas are only watched and lapse) */
  take: boolean;
  /** Demo prices run at any hour */
  ignoreHours?: boolean;
  /** Intraday square-off time (IST) */
  squareOff?: string;
  /** Swing trades on their last day are closed at this time (IST) */
  swingExit?: string;
}

/** A jump past the entry by more than this share of the risk is not chased (a real order would not get that price either). */
export const MAX_CHASE_R = 0.5;

const r2 = (n: number) => Math.round(n * 100) / 100;

export function closeIdea(i: Idea, price: number, now: number, status: 'won' | 'lost' | 'timeout', why: string): void {
  const product = i.kind === 'swing' ? 'delivery' : 'intraday';
  const gross = (i.side === 'long' ? price - (i.fillPrice ?? i.entry) : (i.fillPrice ?? i.entry) - price) * i.qty;
  i.exitPrice = price;
  i.exitTs = now;
  i.exitReason = why;
  i.netPnl = netPnl(i.fillPrice ?? i.entry, price, i.qty, i.side, product);
  i.charges = r2(gross - i.netPnl);
  i.r = i.riskRs > 0 ? r2(i.netPnl / i.riskRs) : 0;
  i.status = status;
  i.openPnl = undefined;
}

/**
 * Moves one idea along with a new price: waiting -> open (paper entry) -> won / lost / timeout, or waiting -> expired / missed.
 * Returns true when the status changed (so it must be saved). The fill is the live price, the same as a market order would
 * get; a target is filled at the target price (like a limit order) and a stop at the live price (like a stop-market order).
 */
export function track(i: Idea, q: Quote, now: number, opts: TrackOptions): boolean {
  i.ltp = q.ltp;
  const inHours = opts.ignoreHours || inMarketHours(now);
  const long = i.side === 'long';
  const risk = Math.abs(i.entry - i.stop);
  const price = q.ltp;

  if (i.status === 'waiting') {
    if (now > i.validUntil) {
      i.status = 'expired';
      i.exitReason = 'Price never reached the entry in time';
      return true;
    }
    if (!inHours) return false;
    const hitStop = long ? price <= i.stop : price >= i.stop;
    if (hitStop) {
      i.status = 'expired';
      i.exitReason = 'Price reached the stop level before the entry: the idea broke';
      return true;
    }
    const triggered = long ? price >= i.entry : price <= i.entry;
    if (!triggered) return false;
    if (!opts.take) return false;
    const chase = long ? price - i.entry : i.entry - price;
    if (chase > MAX_CHASE_R * risk) {
      i.status = 'missed';
      i.exitReason = `Price jumped to ${price.toFixed(2)}, past the entry ${i.entry.toFixed(2)}: not chased`;
      return true;
    }
    i.status = 'open';
    i.fillPrice = price;
    i.fillTs = now;
    i.daysHeld = 1;
    i.lastDay = istDate(now);
    return true;
  }

  if (i.status !== 'open' || !inHours) return false;
  const day = istDate(now);
  if (i.lastDay !== day) {
    i.lastDay = day;
    i.daysHeld = (i.daysHeld ?? 1) + 1;
  }
  const fill = i.fillPrice ?? i.entry;
  i.openPnl = r2((long ? price - fill : fill - price) * i.qty);
  if (long ? price <= i.stop : price >= i.stop) {
    closeIdea(i, price, now, 'lost', `Stop hit at ${price.toFixed(2)}`);
    return true;
  }
  if (long ? price >= i.target : price <= i.target) {
    closeIdea(i, i.target, now, 'won', `Target ${i.target.toFixed(2)} reached`);
    return true;
  }
  const mins = istMinutes(now);
  if (i.kind === 'intraday') {
    const nextDay = i.lastDay !== istDate(i.fillTs ?? now);
    if (nextDay || (!opts.ignoreHours && mins >= parseHHMM(opts.squareOff ?? '15:15'))) {
      closeIdea(i, price, now, 'timeout', 'Intraday square-off at 15:15');
      return true;
    }
  } else {
    const days = i.daysHeld ?? 1;
    if (days > SWING_MAX_DAYS || (days === SWING_MAX_DAYS && (opts.ignoreHours || mins >= parseHHMM(opts.swingExit ?? '15:20')))) {
      closeIdea(i, price, now, 'timeout', `Held ${SWING_MAX_DAYS} trading days: closed at the market price`);
      return true;
    }
  }
  return false;
}
