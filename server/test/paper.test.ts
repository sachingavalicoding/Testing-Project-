import { describe, expect, it } from 'vitest';
import { track } from '../src/paper/tracker.ts';
import { report, summarise } from '../src/paper/stats.ts';
import { IdeaService } from '../src/ideas/service.ts';
import { Db } from '../src/db/db.ts';
import { MarketStore } from '../src/market/store.ts';
import { defaultSettings } from '../src/settings.ts';
import { at, idea, orbDay, quote } from './helpers.ts';

const opts = { take: true };

describe('paper tracker', () => {
  it('waits, fills at the live price when the entry trades, and wins at the target', () => {
    const i = idea();
    expect(track(i, quote(99.6, at('10:01')), at('10:01'), opts)).toBe(false);
    expect(i.status).toBe('waiting');
    expect(track(i, quote(100.05, at('10:02')), at('10:02'), opts)).toBe(true);
    expect(i.status).toBe('open');
    expect(i.fillPrice).toBe(100.05);
    expect(track(i, quote(102.2, at('10:30')), at('10:30'), opts)).toBe(true);
    expect(i.status).toBe('won');
    expect(i.exitPrice).toBe(102); // the target, like a limit order
    expect(i.netPnl).toBeGreaterThan(0);
    expect(i.netPnl).toBeLessThan((102 - 100.05) * 100);
    expect(i.r).toBeGreaterThan(1);
  });
  it('loses at the stop at the live price (a gap through the stop costs more)', () => {
    const i = idea();
    track(i, quote(100, at('10:02')), at('10:02'), opts);
    track(i, quote(98.8, at('10:40')), at('10:40'), opts);
    expect(i.status).toBe('lost');
    expect(i.exitPrice).toBe(98.8);
    expect(i.netPnl).toBeLessThan(-120);
  });
  it('does not chase a jump far past the entry', () => {
    const i = idea();
    track(i, quote(100.7, at('10:02')), at('10:02'), opts);
    expect(i.status).toBe('missed');
  });
  it('an idea that hits its stop before the entry expires', () => {
    const i = idea();
    track(i, quote(98.9, at('10:02')), at('10:02'), opts);
    expect(i.status).toBe('expired');
  });
  it('lapses after its time and squares off intraday at 15:15', () => {
    const a = idea();
    track(a, quote(99.5, at('14:31')), at('14:31'), opts);
    expect(a.status).toBe('expired');
    const b = idea();
    track(b, quote(100, at('11:00')), at('11:00'), opts);
    track(b, quote(100.5, at('15:15')), at('15:15'), opts);
    expect(b.status).toBe('timeout');
    expect(b.exitPrice).toBe(100.5);
  });
  it('a short wins when price falls to its target', () => {
    const s = idea({ side: 'short', entry: 100, stop: 101, target: 98 });
    track(s, quote(99.95, at('10:05')), at('10:05'), opts);
    expect(s.status).toBe('open');
    track(s, quote(97.9, at('11:00')), at('11:00'), opts);
    expect(s.status).toBe('won');
    expect(s.netPnl).toBeGreaterThan(0);
  });
  it('a swing trade is closed on its 10th trading day', () => {
    const s = idea({ kind: 'swing', setup: 'breakout_20d', validUntil: at('15:30', '2026-12-17'), maxHoldDays: 10 });
    track(s, quote(100.1, at('10:00')), at('10:00'), opts);
    const days = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29'];
    for (const d of days) track(s, quote(100.5, at('12:00', d)), at('12:00', d), opts);
    expect(s.status).toBe('open');
    expect(s.daysHeld).toBe(10);
    track(s, quote(100.6, at('15:21', '2026-12-29')), at('15:21', '2026-12-29'), opts);
    expect(s.status).toBe('timeout');
  });
  it('does nothing outside market hours', () => {
    const i = idea();
    expect(track(i, quote(100.2, at('09:00')), at('09:00'), opts)).toBe(false);
    expect(i.status).toBe('waiting');
  });
});

describe('stats', () => {
  it('win rate, net after charges, profit factor and best-only results', () => {
    const t = (net: number, best = false, setup: 'orb' | 'pdh_break' = 'orb') => idea({ status: net > 0 ? 'won' : 'lost', netPnl: net, r: net / 100, charges: 10, best, setup, exitTs: at('11:00') });
    const trades = [t(200, true), t(-100), t(-100, true), t(150, false, 'pdh_break')];
    const s = summarise(trades);
    expect(s.trades).toBe(4);
    expect(s.winRate).toBe(50);
    expect(s.net).toBe(150);
    expect(s.profitFactor).toBe(1.75);
    const r = report(trades);
    expect(r.best.trades).toBe(2);
    expect(r.best.net).toBe(100);
    expect(r.bySetup.map((x) => x.setup)).toEqual(['pdh_break', 'orb']);
  });
});

describe('IdeaService', () => {
  it('finds an idea in the scan, takes it on paper, and reports the result', async () => {
    const { candles, quote: q, now } = orbDay();
    const db = new Db(':memory:');
    const store = new MarketStore();
    store.update([{ ...q, ts: now - 1000 }]);
    store.seedCandles('TEST', candles);
    let clock = now;
    const settings = { ...defaultSettings(30000, 200), minScore: 0, bestMinScore: 0 };
    const svc = new IdeaService({ db, store, feed: { name: 'test', getCandles: async () => [] }, settings: () => settings, symbols: ['TEST'], demo: false, now: () => clock });
    expect(await svc.scanIntraday(now)).toBeGreaterThan(0);
    const st = svc.state();
    expect(st.best?.symbol).toBe('TEST');
    const orb = st.intraday.find((i) => i.setup === 'orb')!;
    clock = now + 60_000;
    svc.onQuotes([quote(orb.entry + 0.05, clock)]);
    expect(svc.paper().open).toHaveLength(1);
    clock += 60_000;
    svc.onQuotes([quote(orb.target + 0.1, clock)]);
    const p = svc.paper();
    expect(p.open).toHaveLength(0);
    expect(p.closed[0].status).toBe('won');
    expect(p.closed[0].best).toBe(true);
    expect(p.report.all.winRate).toBe(100);
    expect(svc.state().results.all.trades).toBe(1);
    // A restart reads waiting and open ideas back from the database
    expect(new IdeaService({ db, store, feed: { name: 'test', getCandles: async () => [] }, settings: () => settings, symbols: ['TEST'], demo: false }).paper().closed).toHaveLength(1);
  });
});

describe('Paper trade button', () => {
  it('opens a waiting idea at the live price, and refuses when the market is closed', async () => {
    const { candles, quote: q, now } = orbDay();
    const db = new Db(':memory:');
    const store = new MarketStore();
    store.update([{ ...q, ts: now - 1000 }]);
    store.seedCandles('TEST', candles);
    let clock = now;
    const settings = { ...defaultSettings(30000, 200), minScore: 0 };
    const svc = new IdeaService({ db, store, feed: { name: 'test', getCandles: async () => [] }, settings: () => settings, symbols: ['TEST'], demo: false, now: () => clock });
    await svc.scanIntraday(now);
    const id = svc.state().intraday[0].id;
    clock = at('16:00');
    expect(() => svc.takeNow(id)).toThrow(/market is closed/);
    clock = now + 5000;
    const t = svc.takeNow(id);
    expect(t.status).toBe('open');
    expect(t.fillPrice).toBe(100.98);
    expect(t.manual).toBe(true);
    expect(() => svc.takeNow(id)).toThrow(/already taken/);
  });
});
