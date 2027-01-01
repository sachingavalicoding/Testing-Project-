import { describe, expect, it } from 'vitest';
import { netPnl, roundTripCharges } from '../src/lib/charges.ts';
import { findIntraday } from '../src/ideas/intraday.ts';
import { findSwing } from '../src/ideas/swing.ts';
import { finalize, newsPart, validUntilFor } from '../src/ideas/finalize.ts';
import { defaultSettings } from '../src/settings.ts';
import { weekdaysAhead } from '../src/ideas/util.ts';
import { at, breakoutDays, orbDay } from './helpers.ts';

const noNews = { mood: 0, resultsSoon: false, items: [], available: true };

describe('charges', () => {
  it('intraday round trip of 100 shares at 1000 costs about ₹83', () => {
    const c = roundTripCharges(1000, 1000, 100, 'intraday');
    expect(c).toBeGreaterThan(80);
    expect(c).toBeLessThan(86);
  });
  it('delivery has STT both ways and the DP charge', () => {
    const c = roundTripCharges(1000, 1000, 100, 'delivery');
    expect(c).toBeGreaterThan(200 + 40 + 20); // 0.1% STT each way + brokerage + DP
  });
  it('a short makes money when price falls', () => {
    expect(netPnl(100, 98, 100, 'short', 'intraday')).toBeGreaterThan(150);
    expect(netPnl(100, 98, 100, 'long', 'intraday')).toBeLessThan(-200);
  });
});

describe('intraday setups', () => {
  it('finds an opening range breakout with entry above the range high, stop under, target at 2R', () => {
    const { candles, quote, now } = orbDay();
    const ideas = findIntraday({ q: quote, candles, marketPct: 0, now });
    const orb = ideas.find((i) => i.setup === 'orb');
    expect(orb).toBeDefined();
    expect(orb!.side).toBe('long');
    expect(orb!.entry).toBe(101.05);
    expect(orb!.stop).toBeLessThan(orb!.entry);
    expect(orb!.target - orb!.entry).toBeCloseTo(2 * (orb!.entry - orb!.stop), 1);
    expect(orb!.reasons.join(' ')).toContain('Opening range');
  });
  it('gives nothing before 09:30 or after 14:30', () => {
    const { candles, quote } = orbDay();
    expect(findIntraday({ q: quote, candles, marketPct: 0, now: at('09:25') })).toHaveLength(0);
    expect(findIntraday({ q: { ...quote, ts: at('14:45') }, candles, marketPct: 0, now: at('14:45') })).toHaveLength(0);
  });
  it('no long ideas when the market is falling hard', () => {
    const { candles, quote, now } = orbDay();
    expect(findIntraday({ q: quote, candles, marketPct: -1.2, now }).filter((i) => i.side === 'long')).toHaveLength(0);
  });
});

describe('swing setups', () => {
  it('finds a 20-day high breakout with a buy-stop above the last high', () => {
    const days = breakoutDays();
    const s = findSwing({ symbol: 'TEST', days, market20: 0 });
    const b = s.find((x) => x.setup === 'breakout_20d');
    expect(b).toBeDefined();
    expect(b!.entry).toBe(131.55);
    const stopPct = ((b!.entry - b!.stop) / b!.entry) * 100;
    expect(stopPct).toBeGreaterThanOrEqual(1.5);
    expect(stopPct).toBeLessThanOrEqual(7);
  });
  it('needs at least 60 days of history', () => {
    expect(findSwing({ symbol: 'TEST', days: breakoutDays().slice(-40), market20: 0 })).toHaveLength(0);
  });
});

describe('finalize', () => {
  const s = { ...defaultSettings(30000, 200), minScore: 0 };
  const cand = () => findIntraday({ ...orbDay(), q: orbDay().quote, marketPct: 0 }).find((i) => i.setup === 'orb')!;

  it('sizes so the loss at the stop with charges stays within the risk per trade', () => {
    const r = finalize(cand(), noNews, undefined, 'ORB', s, orbDay().now, false);
    expect('idea' in r).toBe(true);
    if (!('idea' in r)) return;
    expect(r.idea.qty).toBeGreaterThan(0);
    expect(r.idea.riskRs).toBeLessThanOrEqual(200);
    expect(r.idea.rewardRs).toBeGreaterThan(r.idea.riskRs);
    expect(r.idea.score).toBe(r.idea.scoreParts.reduce((a, p) => a + p.points, 0));
    expect(r.idea.validUntil).toBe(at('14:30'));
  });
  it('drops a long against clearly bad news', () => {
    const r = finalize(cand(), { ...noNews, mood: -3, items: [{ title: 'X plunges on probe', link: '', source: '', ts: 0 }] }, undefined, 'ORB', s, orbDay().now, false);
    expect('reject' in r).toBe(true);
  });
  it('good news adds points, missing news counts as neutral', () => {
    const c = cand();
    expect(newsPart(c, { ...noNews, mood: 2 }).part.points).toBe(15);
    expect(newsPart(c, { ...noNews, available: false }).part.points).toBe(5);
  });
  it('drops ideas under the minimum score', () => {
    expect('reject' in finalize(cand(), noNews, undefined, 'ORB', { ...s, minScore: 99 }, orbDay().now, false)).toBe(true);
  });
});

describe('dates', () => {
  it('counts weekdays only', () => {
    // Friday 18 Dec 2026 + 1 weekday = Monday 21 Dec
    expect(weekdaysAhead(at('10:00', '2026-12-18'), 1)).toBe(at('15:30', '2026-12-21'));
  });
  it('a swing idea made after the close is valid for the next 3 trading days', () => {
    expect(validUntilFor('swing', at('16:00', '2026-12-18'), false)).toBe(at('15:30', '2026-12-23'));
    expect(validUntilFor('swing', at('11:00', '2026-12-15'), false)).toBe(at('15:30', '2026-12-17'));
  });
});
