import { useEffect, useState } from 'react';
import { get, type IdeasState, type Status } from './api.ts';
import Ideas from './Ideas.tsx';
import PaperView from './Paper.tsx';
import SettingsView from './SettingsView.tsx';

type Tab = 'ideas' | 'paper' | 'settings';
const NAV: [Tab, string, string][] = [['ideas', '🎯', 'Ideas'], ['paper', '📊', 'Paper results'], ['settings', '⚙️', 'Settings']];

interface Live { status: Status; ideas: IdeasState }

function useLive() {
  const [live, setLive] = useState<Live>();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const es = new EventSource('/api/stream');
    es.onmessage = (e) => { setLive(JSON.parse(e.data)); setConnected(true); };
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, []);
  return { live, connected };
}

export default function App() {
  const { live, connected } = useLive();
  const [tab, setTab] = useState<Tab>('ideas');
  const [status, setStatus] = useState<Status>();
  useEffect(() => {
    const load = () => get<Status>('/api/status').then(setStatus).catch(() => undefined);
    void load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  const meta = live?.status ?? status;

  return (
    <div className="mx-auto max-w-3xl p-3 pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-600 text-sm font-black text-white">IQ</div>
          <div>
            <h1 className="text-lg font-extrabold leading-none tracking-tight">Stock <span className="text-sky-400">IQ</span></h1>
            <div className="mt-0.5 text-[10px] uppercase tracking-widest text-slate-500">Idea scanner · Nifty 100</div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full bg-sky-500/15 px-3 py-1 font-bold tracking-wide text-sky-300 ring-1 ring-sky-500/30">PAPER ONLY</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 px-2.5 py-1 text-slate-400">
            <span className={`inline-flex h-2 w-2 rounded-full ${connected ? 'bg-green-400' : 'bg-red-500'}`} />
            {connected ? (meta?.marketOpen ? 'Market open' : 'Market closed') : 'Offline'}
          </span>
        </div>
      </header>

      <Honesty />
      <UpstoxBanner meta={meta} />
      {live?.ideas.demo && (
        <div className="mb-3 rounded-lg bg-amber-900/40 p-2.5 text-xs text-amber-200">
          <b>Demo prices.</b> The app is running on made-up prices (FEED=mock), so these ideas and results are only a demo. They are kept apart from real results.
        </div>
      )}

      {tab === 'ideas' && (live ? <Ideas s={live.ideas} /> : <p className="text-slate-400">Connecting to the server…</p>)}
      {tab === 'paper' && <PaperView />}
      {tab === 'settings' && <SettingsView />}

      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-slate-800 bg-slate-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        {NAV.map(([t, icon, label]) => (
          <button key={t} onClick={() => setTab(t)}
            className={`relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${tab === t ? 'text-sky-400' : 'text-slate-500 hover:text-slate-300'}`}>
            {tab === t && <span className="absolute inset-x-6 top-0 h-0.5 rounded-b bg-sky-400" />}
            <span className="text-base leading-none">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Honesty() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-3 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs text-slate-400">
      <b className="text-slate-200">Ideas, not promises.</b> No scanner knows the future: many good-looking ideas still hit their stop.
      Every idea is taken on <b>paper only</b> (no real orders, ever) so you can judge the results yourself in Paper results.{' '}
      <button className="text-sky-400 underline" onClick={() => setOpen(!open)}>{open ? 'Less' : 'How it works'}</button>
      {open && (
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>Every minute in market hours the app checks the Nifty 100 shares for six intraday setups, and after the close for two swing setups (held up to 10 trading days).</li>
          <li>Each idea gets a score out of 100: chart (trend, volume, strength against the market, plan quality) 75, news 15, and that setup's own paper record 10.</li>
          <li>The single best idea is the highest score still waiting for its entry, if it scores at least the "best idea" minimum. If none does, the app says so: no trade is also a choice.</li>
          <li>Paper entries fill at the live price when the entry trades. Targets fill at the target, stops at the live price (so gaps cost extra), and all Upstox charges are taken off.</li>
          <li>Judge the results after at least 30 to 50 closed trades. A few trades prove nothing either way.</li>
        </ul>
      )}
    </div>
  );
}

function UpstoxBanner({ meta }: { meta?: Status }) {
  if (!meta) return null;
  const login = <a href="/api/auth/upstox/login" className="mt-2 inline-block rounded bg-violet-700 px-4 py-2 text-sm font-bold">Login with Upstox</a>;
  if (meta.feedWanted === 'upstox' && meta.upstoxState === 'not_configured') {
    return <div className="mb-3 rounded bg-amber-900/50 p-3 text-sm">Upstox keys are missing, so the app shows <b>demo prices</b>. Put UPSTOX_API_KEY and UPSTOX_API_SECRET in the .env file, then restart the server.</div>;
  }
  if (meta.upstoxState === 'expired') {
    return <div className="mb-3 rounded bg-red-900/60 p-3 text-sm"><b>Your Upstox login expired.</b> Upstox logins end every day around 3:30 AM. Log in again to get live prices and new ideas.<div>{login}</div></div>;
  }
  if (meta.feedWanted === 'upstox' && meta.upstoxState === 'logged_out') {
    return <div className="mb-3 rounded bg-amber-900/50 p-3 text-sm">Log in to Upstox to get live prices (needed for ideas; the app only reads prices).<div>{login}</div></div>;
  }
  return meta.feedError ? <div className="mb-3 rounded bg-amber-900/50 p-2 text-xs">Price feed: {meta.feedError}</div> : null;
}
