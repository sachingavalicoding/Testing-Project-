// All settings come from environment variables (see ../../.env.example). Secrets never live in code.

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${raw}"`);
  return n;
}

function str(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

export type FeedKind = 'upstox' | 'mock';

export interface Config {
  port: number;
  /** One shared password for the whole app. Set it on any server reachable from the internet */
  appPassword: string;
  dbPath: string;
  feed: FeedKind;
  upstox: { apiKey: string; apiSecret: string; redirectUri: string; accessToken: string };
  /** First values of the paper settings (the Settings tab can change them later) */
  paper: { capital: number; riskPerTrade: number };
}

export function loadConfig(): Config {
  const feed = str('FEED', 'mock');
  if (feed !== 'upstox' && feed !== 'mock') throw new Error(`FEED must be "upstox" or "mock"`);
  return {
    port: num('PORT', 8080),
    appPassword: str('APP_PASSWORD'),
    dbPath: str('DB_PATH', './data/stock-iq.db'),
    feed,
    upstox: {
      apiKey: str('UPSTOX_API_KEY'),
      apiSecret: str('UPSTOX_API_SECRET'),
      redirectUri: str('UPSTOX_REDIRECT_URI', 'http://localhost:8080/api/auth/upstox/callback'),
      accessToken: str('UPSTOX_ACCESS_TOKEN'),
    },
    paper: { capital: num('CAPITAL', 30000), riskPerTrade: num('RISK_PER_TRADE', 200) },
  };
}
