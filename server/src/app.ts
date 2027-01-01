import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import type { Db } from './db/db.ts';
import type { MarketStore } from './market/store.ts';
import type { PriceFeed } from './market/feed.ts';
import { inMarketHours, istDate } from './market/time.ts';
import type { UpstoxClient } from './broker/upstoxClient.ts';
import { saveToken } from './broker/tokenStore.ts';
import type { Candle } from './types.ts';
import type { AppSettings } from './settings.ts';
import type { NewsService } from './news/news.ts';
import type { IdeaService } from './ideas/service.ts';
import { SETUPS } from './ideas/types.ts';
import { registerAuth } from './auth.ts';

export interface AppDeps {
  db: Db;
  store: MarketStore;
  feed: PriceFeed;
  ideas: IdeaService;
  upstox?: UpstoxClient;
  /** What FEED= in .env asks for, so the app can say "keys missing" instead of silently showing demo prices. */
  feedWanted?: 'upstox' | 'mock';
  settings: { get(): AppSettings; update(input: unknown): AppSettings };
  news?: NewsService;
  clientDist?: string;
  /** APP_PASSWORD: when set, every /api call needs the login cookie */
  appPassword?: string;
}

function page(title: string, text: string): string {
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
  return `<h2>${esc(title)}</h2><p>${esc(text)}</p><p><a href="/">Back to Stock IQ</a></p>`;
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { db, store, feed, upstox, ideas } = deps;
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true, credentials: true });
  registerAuth(app, deps.appPassword);

  const fail = (msg: string) => ({ ok: false, error: msg });
  const SYMBOL = /^[A-Z0-9&-]{1,20}$/;

  const status = () => ({
    feed: feed.name,
    feedError: (feed as { lastError?: string }).lastError,
    feedWanted: deps.feedWanted,
    upstoxState: upstox ? upstox.authState : 'not_configured',
    marketOpen: inMarketHours(Date.now()),
    paperOnly: true,
    quotes: store.allQuotes().length,
  });

  app.get('/api/status', async () => status());

  /** Ideas now: the single best one, intraday and swing lists, and today's finished ones. */
  app.get('/api/ideas', async () => ideas.state());

  /** Paper results: open trades, closed trades and the report (win rate, net after charges, by setup, by day). */
  app.get('/api/paper', async () => ideas.paper());

  app.get('/api/setups', async () => Object.entries(SETUPS).map(([id, s]) => ({ id, ...s })));

  /** Every closed paper trade as a spreadsheet file. */
  app.get('/api/paper/export.csv', async (_req, reply) => {
    const rows = ideas.paper().closed;
    const cols = ['day', 'kind', 'side', 'symbol', 'setup', 'score', 'best', 'entry', 'stop', 'target', 'qty', 'fillPrice', 'exitPrice', 'status', 'exitReason', 'charges', 'netPnl', 'r', 'daysHeld'] as const;
    const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(c === 'setup' ? SETUPS[r.setup].name : r[c])).join(','))];
    reply.header('content-disposition', `attachment; filename="stock-iq-paper-${istDate()}.csv"`);
    return reply.type('text/csv').send(lines.join('\n'));
  });

  app.get('/api/settings', async () => ({ settings: deps.settings.get() }));
  app.put('/api/settings', async (req, reply) => {
    try {
      return { ok: true, settings: deps.settings.update(req.body) };
    } catch (e) {
      return reply.code(400).send(fail((e as Error).message));
    }
  });

  app.get<{ Params: { symbol: string } }>('/api/news/:symbol', async (req) => {
    const n = await deps.news?.get(req.params.symbol.toUpperCase());
    return n ?? { symbol: req.params.symbol, score: 0, items: [], resultsSoon: false, fetchedAt: Date.now() };
  });

  app.get('/api/events', async () => db.recentEvents(100));

  const ensureQuote = async (symbol: string) => {
    if (!store.quote(symbol)) await feed.watch(symbol);
  };

  // History is cached for 20 seconds (brokers block fast repeat history calls); live ticks are merged on top.
  const candleCache = new Map<string, { ts: number; candles: Candle[] }>();

  app.get<{ Params: { symbol: string }; Querystring: { interval?: string; days?: string } }>(
    '/api/candles/:symbol',
    async (req, reply) => {
      const interval = req.query.interval === 'day' ? 'day' : '1minute';
      const symbol = req.params.symbol.toUpperCase();
      if (!SYMBOL.test(symbol)) return reply.code(400).send(fail('Bad share name'));
      const days = Math.min(400, Math.max(1, Number(req.query.days ?? (interval === 'day' ? 180 : 5))));
      const key = `${symbol}|${interval}|${days}`;
      let hist = candleCache.get(key);
      if (!hist || Date.now() - hist.ts > 20_000) {
        try {
          await ensureQuote(symbol);
          hist = { ts: Date.now(), candles: await feed.getCandles(symbol, interval, days) };
          candleCache.set(key, hist);
        } catch (e) {
          if (interval === 'day' || store.candlesFor(symbol).length === 0) return reply.code(502).send(fail((e as Error).message));
          hist = { ts: Date.now(), candles: [] };
        }
      }
      if (interval === 'day') return hist.candles;
      const live = store.candlesFor(symbol);
      let out = hist.candles.filter((c) => c.t < (live[0]?.t ?? Infinity));
      if (feed.name === 'mock' && out.length && live.length) {
        // Fake history is random: join it to the live candles so the demo chart has no jump.
        const k = live[0].o / out[out.length - 1].c;
        out = out.map((c) => ({ ...c, o: c.o * k, h: c.h * k, l: c.l * k, c: c.c * k }));
      }
      return [...out, ...live];
    },
  );

  // Live updates pushed every 2 seconds (Server-Sent Events: simple, works through any proxy).
  app.get('/api/stream', (req, reply) => {
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = () => {
      const s = ideas.state();
      reply.raw.write(`data: ${JSON.stringify({ status: status(), ideas: s, ts: Date.now() })}\n\n`);
    };
    send();
    const t = setInterval(send, 2000);
    req.raw.on('close', () => clearInterval(t));
  });

  // Upstox login (once a day: Upstox tokens stop working at 03:30 IST). The token is kept on the server only.
  app.get('/api/auth/upstox/login', async (_req, reply) => {
    if (!upstox) return reply.code(400).type('text/html').send(page('Upstox keys are not set', 'Put UPSTOX_API_KEY and UPSTOX_API_SECRET in your .env file, restart the server, then try again.'));
    return reply.redirect(upstox.loginUrl());
  });

  // Two paths on purpose: our own, and /upstox/callback, the address many Upstox apps already have registered.
  const callbackPaths = ['/api/auth/upstox/callback', '/upstox/callback'];
  const onCallback = async (req: FastifyRequest<{ Querystring: { code?: string; error?: string; error_description?: string } }>, reply: FastifyReply) => {
    if (!upstox) return reply.code(400).type('text/html').send(page('Upstox keys are not set', 'Put UPSTOX_API_KEY and UPSTOX_API_SECRET in your .env file and restart the server.'));
    if (!req.query.code) {
      return reply.code(400).type('text/html').send(page('Upstox login was not completed', req.query.error_description ?? req.query.error ?? 'No login code came back from Upstox.'));
    }
    try {
      const token = await upstox.exchangeCode(req.query.code);
      saveToken(db, token);
      db.log('info', 'Upstox login OK');
      return reply.redirect('/');
    } catch (e) {
      db.log('warn', `Upstox login failed: ${(e as Error).message}`);
      return reply.code(400).type('text/html').send(
        page('Upstox login failed', 'Check that UPSTOX_API_KEY and UPSTOX_API_SECRET are right and that the redirect URL in your Upstox app is exactly the same as UPSTOX_REDIRECT_URI in .env. Then try again.'),
      );
    }
  };
  for (const path of callbackPaths) app.get(path, onCallback);

  if (!(deps.clientDist && existsSync(join(deps.clientDist, 'index.html')))) {
    // Friendly message instead of a raw 404 when the web app has not been built yet.
    app.get('/', async (_req, reply) =>
      reply.type('text/html').send(
        '<h2>Stock IQ server is running</h2><p>The web app is not built yet. Stop the server (Ctrl+C) and run:</p>' +
          '<pre>npm install\nnpm run build\nnpm start</pre><p>Then reload this page.</p>',
      ),
    );
  }

  if (deps.clientDist && existsSync(join(deps.clientDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: deps.clientDist });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send(fail('Not found')) : reply.sendFile('index.html'),
    );
  }

  return app;
}
