import { netPnl } from '../lib/charges.ts';
import { istDate, istMinutes, MARKET_CLOSE } from '../market/time.ts';
import type { AppSettings } from '../settings.ts';
import type { Summary } from '../paper/stats.ts';
import { part, type Candidate } from './candidate.ts';
import { INTRADAY_UNTIL } from './intraday.ts';
import { SWING_MAX_DAYS } from './swing.ts';
import type { Idea, IdeaNews, ScorePart } from './types.ts';
import { round2, weekdaysAhead } from './util.ts';

/** Trades a setup needs on paper before its own record counts in the score */
export const RECORD_MIN_TRADES = 8;

export function newsPart(c: Candidate, n: IdeaNews): { part: ScorePart; reject?: string } {
  if (!n.available) return { part: part('News', 5, 15, 'news could not be checked (shown as neutral)') };
  const mood = c.side === 'long' ? n.mood : -n.mood;
  const top = n.catalyst ? `${n.catalyst.label}: "${n.catalyst.title}"` : n.items[0] ? `latest: "${n.items[0].title}"` : 'no headlines in the last 3 days';
  if (mood <= -2) return { part: part('News', 0, 15, `news goes against this trade (${top})`), reject: `news goes against the trade (${top})` };
  if (n.resultsSoon && c.kind === 'swing') return { part: part('News', 2, 15, 'results news in the last 2 days: big gaps possible'), reject: 'results / board meeting news: a swing trade could gap through the stop' };
  if (n.resultsSoon) return { part: part('News', 4, 15, `results news in the last 2 days: moves can be wild (${top})`) };
  const pts = mood >= 2 ? 15 : mood === 1 ? 11 : mood === 0 ? 6 : 2;
  return { part: part('News', pts, 15, mood > 0 ? `news supports the trade (${top})` : mood < 0 ? `news leans against (${top})` : n.items.length ? `neutral news (${top})` : 'no news: a pure chart trade') };
}

export function recordPart(setupName: string, s: Summary | undefined): ScorePart {
  if (!s || s.trades < RECORD_MIN_TRADES) return part('Paper record', 5, 10, `${setupName}: ${s?.trades ?? 0} paper trades so far, too few to judge (counted as neutral)`);
  const e = s.expectancyR;
  const pts = e > 0.15 ? 10 : e > 0 ? 7 : e > -0.15 ? 4 : 0;
  return part('Paper record', pts, 10, `${setupName}: ${s.trades} paper trades, ${s.winRate}% won, ${e >= 0 ? '+' : ''}${e}R a trade on average`);
}

/** Last moment the entry may trigger: intraday 14:30 today; swing the end of the 3rd trading day. */
export function validUntilFor(kind: Candidate['kind'], now: number, demo: boolean): number {
  if (kind === 'intraday') {
    if (demo) return now + 60 * 60_000;
    const m = istMinutes(now);
    return now + (INTRADAY_UNTIL - m) * 60_000 - (now % 60_000);
  }
  const d = new Date(now + 5.5 * 3600_000).getUTCDay();
  const weekend = d === 0 || d === 6;
  const base = weekend ? weekdaysAhead(now, 0) : istMinutes(now) >= MARKET_CLOSE ? weekdaysAhead(now, 1) : now;
  return weekdaysAhead(base, 2);
}

/**
 * Turns a chart candidate into a full idea: news and the setup's own paper record are added to the score, and the paper
 * size comes from the risk per trade (the loss at the stop after charges never goes past it).
 */
export function finalize(
  c: Candidate,
  news: IdeaNews,
  record: Summary | undefined,
  setupName: string,
  s: AppSettings,
  now: number,
  demo: boolean,
): { idea: Idea } | { reject: string } {
  const np = newsPart(c, news);
  if (np.reject) return { reject: np.reject };
  const parts = [...c.parts, np.part, recordPart(setupName, record)];
  const score = parts.reduce((x, p) => x + p.points, 0);
  if (score < s.minScore) return { reject: `score ${score} is under the minimum ${s.minScore}` };

  const product = c.kind === 'swing' ? 'delivery' : 'intraday';
  const perShare = Math.abs(c.entry - c.stop);
  const power = c.kind === 'swing' ? s.capital : s.capital * s.intradayLeverage;
  const risk = c.kind === 'swing' ? s.swingRiskPerTrade : s.riskPerTrade;
  let qty = Math.min(Math.floor(risk / perShare), Math.floor(power / c.entry));
  while (qty > 0 && -netPnl(c.entry, c.stop, qty, c.side, product) > risk) qty--;
  if (qty < 1) return { reject: 'the risk per trade is too small for even one share with this stop' };
  const riskRs = round2(-netPnl(c.entry, c.stop, qty, c.side, product));
  const rewardRs = round2(netPnl(c.entry, c.target, qty, c.side, product));
  if (rewardRs < riskRs) return { reject: 'after charges the reward is too small for the risk' };

  const day = istDate(now);
  return {
    idea: {
      id: `${day}:${c.kind}:${c.symbol}:${c.setup}${demo ? ':demo' : ''}`,
      day,
      createdAt: now,
      kind: c.kind,
      side: c.side,
      symbol: c.symbol,
      setup: c.setup,
      entry: c.entry,
      stop: c.stop,
      target: c.target,
      rr: round2(Math.abs(c.target - c.entry) / perShare),
      qty,
      riskRs,
      rewardRs,
      score,
      scoreParts: parts,
      reasons: c.reasons,
      invalidIf: c.invalidIf,
      news,
      validUntil: validUntilFor(c.kind, now, demo),
      maxHoldDays: c.kind === 'swing' ? SWING_MAX_DAYS : 0,
      status: 'waiting',
      best: false,
      demo,
      ltp: c.ltp,
    },
  };
}
