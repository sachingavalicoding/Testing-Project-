import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { clearToken, loadToken } from './broker/tokenStore.ts';
import { UpstoxClient } from './broker/upstoxClient.ts';
import { loadConfig } from './config.ts';
import { Db } from './db/db.ts';
import { IdeaService } from './ideas/service.ts';
import type { PriceFeed } from './market/feed.ts';
import { MockFeed } from './market/mockFeed.ts';
import { seedHistory } from './market/seed.ts';
import { MarketStore } from './market/store.ts';
import { UpstoxFeed } from './market/upstoxFeed.ts';
import { NewsService } from './news/news.ts';
import { defaultSettings, loadSettings, saveSettings, validateSettings, type AppSettings } from './settings.ts';
import { UNIVERSE } from './universe/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const config = loadConfig();
const db = new Db(resolve(here, '..', config.dbPath));
const store = new MarketStore();

let upstox: UpstoxClient | undefined;
if (config.upstox.apiKey) {
  upstox = new UpstoxClient({ ...config.upstox });
  // A token saved by the login button (still before its 03:30 IST expiry) wins over a token pasted in .env, which may be old.
  const saved = loadToken(db);
  if (saved) upstox.setToken(saved);
  upstox.onUnauthorized = () => {
    clearToken(db);
    db.log('warn', 'Upstox rejected the login token (401). Log in again.');
  };
}

let settings: AppSettings = loadSettings(db, defaultSettings(config.paper.capital, config.paper.riskPerTrade));
const feed: PriceFeed = config.feed === 'upstox' && upstox ? new UpstoxFeed(upstox) : new MockFeed();
const news = new NewsService();
const ideas = new IdeaService({ db, store, feed, news, settings: () => settings, symbols: UNIVERSE, demo: feed.name === 'mock' });

await feed.start(UNIVERSE, (quotes) => {
  store.update(quotes);
  ideas.onQuotes(quotes);
});
// Today's 1-minute candles so far, so the intraday setups see the whole day straight after a restart.
void seedHistory(feed, store, UNIVERSE, { log: (m) => db.log('info', m) });
if (feed.name === 'mock') {
  // Demo: a few hours of made-up candles ending at the demo price, so ideas show up without waiting.
  for (const s of UNIVERSE) store.seedCandles(s, (await feed.getCandles(s, '1minute', 1)).slice(-200, -1));
}
ideas.start();

const app = await buildApp({
  appPassword: config.appPassword || undefined,
  db, store, feed, upstox, ideas, news,
  feedWanted: config.feed,
  settings: {
    get: () => settings,
    update(input: unknown) {
      settings = validateSettings(input, settings);
      saveSettings(db, settings);
      db.log('info', 'Settings saved');
      return settings;
    },
  },
  clientDist: [resolve(here, '../../client/dist'), resolve(here, '../../app-build')].find((d) => existsSync(resolve(d, 'index.html'))),
});
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Stock IQ idea scanner on http://localhost:${config.port}  feed=${feed.name}  (paper only: this app cannot place real orders)`);
if (!config.appPassword) console.log('Note: no APP_PASSWORD set. Anyone who can reach this port can use the app. Set one in .env on a server.');

const shutdown = () => {
  feed.stop();
  ideas.stop();
  void app.close().then(() => db.close()).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
