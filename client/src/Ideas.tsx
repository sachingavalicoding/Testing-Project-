import { useState } from 'react';
import Chart, { type Timeframe } from './Chart.tsx';
import { date, pnlColor, post, rupee, SETUP_NAMES, signed, time, type Idea, type IdeasState, type Summary } from './api.ts';

const STATUS: Record<Idea['status'], [string, string]> = {
  waiting: ['Waiting for entry', 'bg-slate-800 text-slate-300'],
  open: ['Taken on paper', 'bg-sky-500/20 text-sky-300'],
  won: ['Won', 'bg-green-400/15 text-green-400'],
  lost: ['Lost', 'bg-red-400/15 text-red-400'],
  timeout: ['Closed at time limit', 'bg-slate-800 text-slate-300'],
  expired: ['Lapsed', 'bg-slate-800 text-slate-500'],
  missed: ['Missed (not chased)', 'bg-slate-800 text-slate-500'],
};

export function StatusBadge({ i }: { i: Idea }) {
  const [text, cls] = STATUS[i.status];
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>;
}

const sideText = (i: Idea) => (i.side === 'long' ? 'BUY' : 'SELL SHORT');
const scoreCls = (s: number) => (s >= 75 ? 'bg-green-400/20 text-green-300' : s >= 65 ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-800 text-slate-300');

type Filter = 'all' | 'intraday' | 'swing' | 'taken' | 'finished';
const FILTERS: [Filter, string][] = [['all', 'All ideas'], ['intraday', 'Intraday'], ['swing', 'Swing ≤10 days'], ['taken', 'On paper'], ['finished', 'Finished']];

export default function Ideas({ s }: { s: IdeasState }) {
  const [f, setF] = useState<Filter>('all');
  const live = [...s.intraday, ...s.swing].sort((a, b) => b.score - a.score).filter((i) => i.id !== s.best?.id);
  const shown =
    f === 'finished' ? s.finished
      : f === 'taken' ? [...(s.best ? [s.best] : []), ...live].filter((i) => i.status === 'open')
        : live.filter((i) => f === 'all' || i.kind === f);
  return (
    <div className="space-y-4">
      <Results r={s.results.all} best={s.results.best} open={s.results.open} />

      <section>
        <h2 className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-500">Best idea now</h2>
        {s.best ? <IdeaCard i={s.best} hero /> : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
            <div className="text-base font-bold text-slate-200">No strong idea right now</div>
            No idea waiting for its entry scores {s.bestMinScore} or more. Not trading is a fine choice: the scanner checks again every minute in market hours.
          </div>
        )}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setF(k)} className={`rounded-full px-3 py-1 text-xs ${f === k ? 'bg-sky-700 font-bold text-white' : 'bg-slate-900 text-slate-400'}`}>{label}</button>
          ))}
          <span className="ml-auto self-center text-[11px] text-slate-500">Market {s.marketPct > 0 ? '+' : ''}{s.marketPct}% · scanned {s.lastIntradayScan ? time(s.lastIntradayScan) : s.lastSwingScan ? time(s.lastSwingScan) : '-'}</span>
        </div>
        {shown.length ? (
          <div className="grid gap-2 md:grid-cols-2">{shown.map((i) => <IdeaCard key={i.id} i={i} />)}</div>
        ) : (
          <p className="text-sm text-slate-500">{f === 'finished' ? 'No finished ideas yet.' : f === 'taken' ? 'Nothing on paper right now.' : 'No ideas here right now. Intraday ideas come between 09:30 and 14:30; swing ideas after the close.'}</p>
        )}
      </section>
    </div>
  );
}

function Results({ r, best, open }: { r: Summary; best: Summary; open: number }) {
  const verdict = r.trades < 30 ? `Too early to judge (${r.trades} of 30 closed trades)` : r.net > 0 && r.expectancyR > 0 ? 'Doing well on paper so far' : 'Not doing well on paper so far';
  const cls = r.trades < 30 ? 'text-slate-300' : r.net > 0 && r.expectancyR > 0 ? 'text-green-400' : 'text-red-400';
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
      <div className={`mb-2 text-sm font-bold ${cls}`}>Paper results: {verdict}</div>
      <div className="grid grid-cols-4 gap-2 text-center">
        <Mini label="Closed" value={`${r.trades}`} />
        <Mini label="Win rate" value={r.trades ? `${r.winRate}%` : '-'} />
        <Mini label="Net after charges" value={signed(r.net)} cls={pnlColor(r.net)} />
        <Mini label="Open now" value={`${open}`} />
      </div>
      {best.trades > 0 && <div className="mt-2 text-[11px] text-slate-500">Only the #1 ideas: {best.trades} closed, {best.winRate}% won, <span className={pnlColor(best.net)}>{signed(best.net)}</span> after charges.</div>}
    </section>
  );
}

function Mini({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div className="rounded-lg bg-slate-950/60 p-1.5">
      <div className="text-[9px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`num text-sm font-extrabold ${cls}`}>{value}</div>
    </div>
  );
}

export function IdeaCard({ i, hero = false }: { i: Idea; hero?: boolean }) {
  const [open, setOpen] = useState(hero);
  const risk = Math.abs(i.entry - i.stop);
  const pctOf = (x: number) => ((Math.abs(x - i.entry) / i.entry) * 100).toFixed(2);
  return (
    <div className={`rounded-2xl border bg-slate-900 ${hero ? 'border-sky-700/60 shadow-lg shadow-sky-950/40' : 'border-slate-800'}`}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 p-3 text-left">
        <span className={`num rounded-lg px-2 py-1 text-sm font-extrabold ${scoreCls(i.score)}`}>{i.score}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`text-base font-bold ${hero ? 'text-lg' : ''}`}>{i.symbol}</span>
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${i.side === 'long' ? 'bg-green-400/15 text-green-400' : 'bg-red-400/15 text-red-400'}`}>{sideText(i)}</span>
            <span className="text-xs text-slate-500">{i.kind === 'swing' ? 'Swing ≤10 days' : 'Intraday'}</span>
            <StatusBadge i={i} />
            {i.news.catalyst && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">📰 {i.news.catalyst.label}</span>}
          </div>
          <div className="truncate text-xs text-slate-400">{SETUP_NAMES[i.setup] ?? i.setup}</div>
        </div>
        <div className="num text-right text-xs">
          <div>Entry <b className="text-slate-100">{i.entry.toFixed(2)}</b></div>
          {i.ltp !== undefined && <div className="text-slate-500">Now {i.ltp.toFixed(2)}</div>}
        </div>
      </button>
      {!open && (
        <div className="num flex justify-between border-t border-slate-800/60 px-3 py-1.5 text-xs text-slate-400">
          <span>Stop <b className="text-red-400">{i.stop.toFixed(2)}</b></span>
          <span>Target <b className="text-green-400">{i.target.toFixed(2)}</b></span>
          <span>{i.rr}:1 · risk {rupee(i.riskRs)}</span>
        </div>
      )}

      {open && (
        <div className="space-y-3 border-t border-slate-800 p-3 text-sm">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Box label={i.side === 'long' ? 'Entry: buy above' : 'Entry: sell below'} value={i.entry.toFixed(2)} />
            <Box label={`Stop (−${pctOf(i.stop)}%)`} value={i.stop.toFixed(2)} cls="text-red-400" />
            <Box label={`Target (+${pctOf(i.target)}%)`} value={i.target.toFixed(2)} cls="text-green-400" />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <Box label="Reward : risk" value={`${i.rr} : 1`} small />
            <Box label={`Paper size (${i.qty} shares)`} value={rupee(Math.round(i.qty * i.entry))} small />
            <Box label="Lose at stop / win at target" value={`${rupee(i.riskRs)} / ${rupee(i.rewardRs)}`} small />
          </div>
          <p className="text-[11px] text-slate-500">Money shown after all Upstox charges. Risk per share {risk.toFixed(2)}. {i.kind === 'intraday' ? `Entry valid until ${time(i.validUntil)}.` : `Entry valid until ${date(i.validUntil)} close.`}</p>

          {i.status === 'waiting' && <TakeButton i={i} />}

          {(i.status !== 'waiting') && (
            <div className="rounded-lg bg-slate-950/60 p-2 text-xs">
              {i.fillPrice !== undefined && <div>Paper entry{i.manual ? ' (taken by hand)' : ''} {i.fillPrice.toFixed(2)} at {i.fillTs ? `${date(i.fillTs)} ${time(i.fillTs)}` : ''}{i.daysHeld && i.kind === 'swing' ? ` · day ${i.daysHeld} of 10` : ''}</div>}
              {i.status === 'open' && i.openPnl !== undefined && <div>Open now: <b className={pnlColor(i.openPnl)}>{signed(i.openPnl)}</b> (before charges)</div>}
              {i.exitPrice !== undefined && <div>Exit {i.exitPrice.toFixed(2)}: {i.exitReason}. Net after charges <b className={pnlColor(i.netPnl ?? 0)}>{signed(i.netPnl ?? 0)}</b> ({(i.r ?? 0) > 0 ? '+' : ''}{i.r}R), charges {rupee(i.charges ?? 0)}</div>}
              {i.exitPrice === undefined && i.exitReason && <div>{i.exitReason}</div>}
            </div>
          )}

          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Why</div>
            <ul className="list-disc space-y-0.5 pl-4 text-slate-300">{i.reasons.map((r, k) => <li key={k}>{r}</li>)}</ul>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">News and catalyst</div>
            {!i.news.available && <p className="text-xs text-slate-500">News could not be checked when the idea was made.</p>}
            {i.news.available && !i.news.items.length && <p className="text-xs text-slate-500">No headlines in the last 3 days: this is a pure chart idea.</p>}
            {i.news.resultsSoon && <p className="mb-1 text-xs text-amber-300">Results / board meeting news in the last 2 days: bigger moves than usual.</p>}
            <ul className="space-y-1 text-xs">
              {i.news.items.map((n, k) => (
                <li key={k}><a href={n.link} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">{n.title}</a> <span className="text-slate-500">{n.source}{n.ts ? ` · ${date(n.ts)}` : ''}</span></li>
              ))}
            </ul>
          </div>

          <details className="rounded-lg border border-slate-800 p-2">
          <summary className="cursor-pointer text-xs font-bold text-sky-400">Score breakdown, when the idea is wrong, and chart</summary>
          <div className="mt-2 space-y-3">
          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Score {i.score} / 100</div>
            <div className="space-y-1">
              {i.scoreParts.map((p) => (
                <div key={p.label} className="text-xs">
                  <div className="flex justify-between"><span className="text-slate-300">{p.label}</span><span className="num text-slate-400">{p.points}/{p.max}</span></div>
                  <div className="h-1 overflow-hidden rounded bg-slate-800"><div className="h-full bg-sky-500" style={{ width: `${(p.points / p.max) * 100}%` }} /></div>
                  <div className="text-[11px] text-slate-500">{p.note}</div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">The idea is wrong if</div>
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-slate-400">{i.invalidIf.map((r, k) => <li key={k}>{r}</li>)}</ul>
          </div>

          <MiniChart i={i} />
          </div>
          </details>
        </div>
      )}
    </div>
  );
}

function TakeButton({ i }: { i: Idea }) {
  const [state, setState] = useState<string>();
  const take = async () => {
    setState('…');
    try {
      await post(`/api/ideas/${encodeURIComponent(i.id)}/take`);
      setState('Taken on paper at the live price.');
    } catch (e) {
      setState((e as Error).message);
    }
  };
  return (
    <div>
      <button onClick={take} className="w-full rounded-lg bg-sky-700 py-2 text-sm font-bold text-white">Paper trade now {i.ltp !== undefined ? `at about ${i.ltp.toFixed(2)}` : ''}</button>
      <p className="mt-1 text-[11px] text-slate-500">{state ?? `Paper only. Without a tap, the app takes it by itself when the price trades ${i.side === 'long' ? 'above' : 'below'} ${i.entry.toFixed(2)}.`}</p>
    </div>
  );
}

function MiniChart({ i }: { i: Idea }) {
  const [tf, setTf] = useState<Timeframe>(i.kind === 'swing' ? 'D' : '5m');
  return (
    <div>
      <div className="mb-1 flex gap-1">
        {(['1m', '5m', '15m', 'D'] as Timeframe[]).map((t) => (
          <button key={t} onClick={() => setTf(t)} className={`rounded px-2 py-0.5 text-xs ${tf === t ? 'bg-sky-700 text-white' : 'bg-slate-800 text-slate-400'}`}>{t}</button>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border border-slate-800">
        <Chart symbol={i.symbol} tf={tf} ind={{ ema9: tf !== 'D', ema21: true, vwap: tf !== 'D', volume: true }} idea={i} />
      </div>
    </div>
  );
}

function Box({ label, value, cls = '', small = false }: { label: string; value: string; cls?: string; small?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-950/60 p-2">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`num font-bold ${small ? 'text-sm' : 'text-lg'} ${cls}`}>{value}</div>
    </div>
  );
}
