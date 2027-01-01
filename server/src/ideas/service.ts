import type { Candle, Quote } from '../types.ts';
import type { Db } from '../db/db.ts';
import type { PriceFeed } from '../market/feed.ts';
import type { MarketStore } from '../market/store.ts';
import { inMarketHours, istDate, istMinutes, MARKET_CLOSE } from '../market/time.ts';
import { catalystOf, type NewsService } from '../news/news.ts';
import type { AppSettings } from '../settings.ts';
import { report, summarise, type Summary } from '../paper/stats.ts';
import { closeIdea, track } from '../paper/tracker.ts';
import { atr } from '../lib/indicators.ts';
import type { Candidate } from './candidate.ts';
import { finalize } from './finalize.ts';
import { findIntraday } from './intraday.ts';
import { findSwing, ret20 } from './swing.ts';
import { SETUPS, type DailyCtx, type Idea, type IdeaNews } from './types.ts';
import { median, pct, round2 } from './util.ts';

export interface IdeaDeps {
  db: Db;
  store: MarketStore;
  feed: Pick<PriceFeed, 'name' | 'getCandles'>;
  news?: Pick<NewsService, 'get'>;
  settings: () => AppSettings;
  symbols: readonly string[];
  /** Demo (mock) prices: no clock, results kept apart */
  demo: boolean;
  now?: () => number;
}

const SQUARE_OFF = '15:15';
const HISTORY_FROM = 8 * 60 + 45;

/** The scanner and the paper trader: finds ideas every minute, takes each on paper, and follows it to the end. */
export class IdeaService {
  private readonly live = new Map<string, Idea>();
  /** Finished daily candles per share, oldest first */
  private days = new Map<string, Candle[]>();
  private historyDay = '';
  private historyBusy = false;
  private historyRetryAt = 0;
  private lastMinute = 0;
  private swingKey = '';
  private scanning = false;
  lastIntradayScan = 0;
  lastSwingScan = 0;
  lastRejects: Array<{ symbol: string; setup: string; why: string }> = [];
  private timer?: NodeJS.Timeout;

  constructor(private readonly d: IdeaDeps) {
    for (const i of d.db.liveIdeas()) if (i.demo === d.demo) this.live.set(i.id, i);
  }

  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  start(everyMs = 5000): void {
    this.timer = setInterval(() => void this.tick(), everyMs);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** New prices: move every waiting and open idea along. */
  onQuotes(quotes: Quote[]): void {
    const s = this.d.settings();
    const now = this.now();
    const bySymbol = new Map(quotes.map((q) => [q.symbol, q]));
    for (const i of [...this.live.values()]) {
      const q = bySymbol.get(i.symbol);
      if (!q) continue;
      const was = i.status;
      if (!track(i, q, now, { take: s.paperAuto, ignoreHours: this.d.demo, squareOff: SQUARE_OFF })) continue;
      if (was === 'waiting' && i.status === 'open') {
        this.d.db.log('info', `Paper ${i.side === 'long' ? 'buy' : 'short'} ${i.qty} ${i.symbol} at ${i.fillPrice} (${SETUPS[i.setup].name})`);
      }
      this.persist(i);
    }
  }

  private persist(i: Idea): void {
    this.d.db.saveIdea(i);
    if (i.status !== 'waiting' && i.status !== 'open') {
      this.live.delete(i.id);
      if (i.status === 'won' || i.status === 'lost' || i.status === 'timeout') {
        this.d.db.log('info', `Paper ${i.kind} ${i.side} ${i.symbol} (${SETUPS[i.setup].name}) closed: ${i.exitReason}, net ₹${i.netPnl}`);
      }
    }
  }

  /** Runs every few seconds: history once a day, the intraday scan once a minute, the swing scan once per session. */
  async tick(): Promise<void> {
    const now = this.now();
    const today = istDate(now);
    const mins = istMinutes(now);
    if (this.historyDay !== today && !this.historyBusy && now >= this.historyRetryAt && (this.d.demo || mins >= HISTORY_FROM || this.days.size === 0)) {
      await this.loadHistory(today);
    }
    this.squareOffSweep(now);
    if (this.scanning) return;
    this.scanning = true;
    try {
      const minute = Math.floor(now / 60_000);
      if (minute !== this.lastMinute) {
        this.lastMinute = minute;
        await this.scanIntraday(now);
      }
      const afterClose = mins >= MARKET_CLOSE + 5;
      const key = `${today}:${afterClose ? 'eod' : 'day'}`;
      if (this.days.size && this.swingKey !== key) {
        this.swingKey = key;
        await this.scanSwing(now, afterClose);
      }
    } finally {
      this.scanning = false;
    }
  }

  /** Intraday trades still open after 15:15 are closed at their last price even if no new tick came. */
  private squareOffSweep(now: number): void {
    if (this.d.demo) return;
    const m = istMinutes(now);
    if (m < 15 * 60 + 16) return;
    for (const i of [...this.live.values()]) {
      if (i.kind === 'intraday' && i.status === 'open' && i.ltp) {
        closeIdea(i, i.ltp, now, 'timeout', 'Intraday square-off at 15:15');
        this.persist(i);
      }
    }
  }

  async loadHistory(today: string): Promise<void> {
    this.historyBusy = true;
    const queue = [...this.d.symbols];
    const got = new Map<string, Candle[]>();
    let failed = 0;
    const worker = async () => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
        try {
          const c = (await this.d.feed.getCandles(s, 'day', 200)).filter((x) => istDate(x.t) < today);
          if (c.length) got.set(s, c);
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    this.historyBusy = false;
    if (got.size >= this.d.symbols.length / 2) {
      this.days = got;
      this.historyDay = today;
      this.d.db.log('info', `Loaded daily history for ${got.size} of ${this.d.symbols.length} shares${failed ? ` (${failed} failed)` : ''}`);
    } else {
      this.historyRetryAt = this.now() + 10 * 60_000;
      this.d.db.log('warn', `Daily history loaded for only ${got.size} shares (is Upstox logged in?). Trying again in 10 minutes.`);
    }
  }

  dailyCtx(symbol: string): DailyCtx | undefined {
    const d = this.days.get(symbol);
    if (!d || d.length < 21) return undefined;
    const last = d[d.length - 1];
    const vols = d.slice(-20).map((x) => x.v);
    return { prevHigh: last.h, prevLow: last.l, prevClose: last.c, avgVolume: vols.reduce((a, b) => a + b, 0) / vols.length, atr: atr(d.slice(-40), 14) ?? 0 };
  }

  marketPct(): number {
    return round2(median(this.d.store.allQuotes().filter((q) => q.prevClose > 0).map((q) => pct(q.ltp, q.prevClose))));
  }

  private setupRecords(): Map<string, Summary> {
    const closed = this.d.db.closedIdeas(this.d.demo);
    const out = new Map<string, Summary>();
    for (const setup of Object.keys(SETUPS)) out.set(setup, summarise(closed.filter((t) => t.setup === setup)));
    return out;
  }

  private async newsFor(symbol: string): Promise<IdeaNews> {
    const n = await this.d.news?.get(symbol).catch(() => undefined);
    if (!n) return { mood: 0, resultsSoon: false, items: [], available: false };
    return { mood: n.score, catalyst: catalystOf(n.items), resultsSoon: n.resultsSoon, items: n.items, available: true };
  }

  /** Adds news and the track record, sizes it, and saves it as a new idea (it is then followed on paper). */
  private async accept(cands: Candidate[], now: number): Promise<number> {
    const s = this.d.settings();
    const records = this.setupRecords();
    const rejects: typeof this.lastRejects = [];
    let added = 0;
    // Best chart scores first; news is only fetched for those that can still pass the minimum.
    for (const c of cands.sort((a, b) => b.parts.reduce((x, p) => x + p.points, 0) - a.parts.reduce((x, p) => x + p.points, 0))) {
      const chart = c.parts.reduce((x, p) => x + p.points, 0);
      if (chart + 25 < s.minScore) continue;
      if ([...this.live.values()].some((i) => i.symbol === c.symbol && i.kind === c.kind)) continue;
      const r = finalize(c, await this.newsFor(c.symbol), records.get(c.setup), SETUPS[c.setup].name, s, now, this.d.demo);
      if ('reject' in r) {
        rejects.push({ symbol: c.symbol, setup: SETUPS[c.setup].name, why: r.reject });
        continue;
      }
      if (this.d.db.hasIdea(r.idea.id)) continue; // one idea per share and setup a day
      this.live.set(r.idea.id, r.idea);
      this.d.db.saveIdea(r.idea);
      added++;
    }
    this.lastRejects = rejects.slice(0, 20);
    if (added) this.markBest();
    return added;
  }

  async scanIntraday(now = this.now()): Promise<number> {
    if (!this.d.demo && !inMarketHours(now)) return 0;
    const s = this.d.settings();
    const market = this.marketPct();
    const cands: Candidate[] = [];
    for (const symbol of this.d.symbols) {
      const q = this.d.store.quote(symbol);
      if (!q) continue;
      for (const c of findIntraday({ q, candles: this.d.store.candlesFor(symbol), daily: this.dailyCtx(symbol), marketPct: market, now, ignoreHours: this.d.demo })) {
        if (c.side === 'short' && !s.allowShorts) continue;
        cands.push(c);
      }
    }
    this.lastIntradayScan = now;
    return this.accept(cands, now);
  }

  /**
   * Swing scan on the finished daily candles. After the close, today's candle is made from today's prices
   * (open, high, low, last price, volume) so the ideas are ready for tomorrow.
   */
  async scanSwing(now = this.now(), afterClose = false): Promise<number> {
    const today = istDate(now);
    const series = new Map<string, Candle[]>();
    for (const symbol of this.d.symbols) {
      let d = this.days.get(symbol);
      if (!d) continue;
      const q = this.d.store.quote(symbol);
      if (afterClose && q && istDate(q.ts) === today && q.volume > 0 && q.high > 0) {
        d = [...d.filter((c) => istDate(c.t) < today), { t: now, o: q.open, h: q.high, l: q.low, c: q.ltp, v: q.volume }];
      }
      series.set(symbol, d);
    }
    const market20 = median([...series.values()].map((d) => ret20(d)).filter((x): x is number => x !== undefined));
    const cands = [...series.entries()].flatMap(([symbol, days]) => findSwing({ symbol, days, market20 }));
    this.lastSwingScan = now;
    return this.accept(cands, now);
  }

  /** The #1 idea now: the best-scored idea still waiting for its entry, if it is strong enough. Marked so its results can be shown apart. */
  best(): Idea | undefined {
    const s = this.d.settings();
    const top = [...this.live.values()].filter((i) => i.status === 'waiting' && i.score >= s.bestMinScore).sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)[0];
    return top;
  }

  private markBest(): void {
    const b = this.best();
    if (b && !b.best) {
      b.best = true;
      this.d.db.saveIdea(b);
    }
  }

  liveIdeas(): Idea[] {
    return [...this.live.values()].sort((a, b) => b.score - a.score);
  }

  state() {
    this.markBest();
    const s = this.d.settings();
    const live = this.liveIdeas();
    const today = istDate(this.now());
    const finished = this.d.db.recentIdeas(this.d.demo, 200).filter((i) => i.status !== 'waiting' && i.status !== 'open' && (i.fillTs !== undefined || i.day === today)).slice(0, 40);
    const closed = this.d.db.closedIdeas(this.d.demo);
    return {
      best: this.best() ?? null,
      bestMinScore: s.bestMinScore,
      intraday: live.filter((i) => i.kind === 'intraday'),
      swing: live.filter((i) => i.kind === 'swing'),
      finished,
      results: { all: summarise(closed), best: summarise(closed.filter((i) => i.best)), open: live.filter((i) => i.status === 'open').length },
      marketPct: this.marketPct(),
      lastIntradayScan: this.lastIntradayScan,
      lastSwingScan: this.lastSwingScan,
      historyLoaded: this.days.size,
      rejects: this.lastRejects,
      demo: this.d.demo,
    };
  }

  /** Paper trade a waiting idea now at the live price (the stop and target stay as planned). */
  takeNow(id: string): Idea {
    const i = this.live.get(id);
    if (!i) throw new Error('This idea is no longer waiting');
    if (i.status !== 'waiting') throw new Error('This idea is already taken on paper');
    const now = this.now();
    if (!this.d.demo && !inMarketHours(now)) throw new Error('The market is closed: paper trades can only start between 09:15 and 15:30');
    const q = this.d.store.quote(i.symbol);
    if (!q) throw new Error(`No live price for ${i.symbol} yet`);
    const long = i.side === 'long';
    if (long ? q.ltp <= i.stop || q.ltp >= i.target : q.ltp >= i.stop || q.ltp <= i.target) throw new Error('The price is already past the stop or the target: this idea no longer works');
    i.status = 'open';
    i.fillPrice = q.ltp;
    i.fillTs = now;
    i.daysHeld = 1;
    i.lastDay = istDate(now);
    i.manual = true;
    i.ltp = q.ltp;
    this.d.db.log('info', `Paper ${long ? 'buy' : 'short'} ${i.qty} ${i.symbol} at ${q.ltp} (taken by hand)`);
    this.d.db.saveIdea(i);
    return i;
  }

  paper() {
    const closed = this.d.db.closedIdeas(this.d.demo);
    return {
      open: this.liveIdeas().filter((i) => i.status === 'open'),
      closed: closed.slice(0, 300),
      report: report(closed),
      demo: this.d.demo,
    };
  }
}
