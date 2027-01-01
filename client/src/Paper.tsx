import { useEffect, useState } from 'react';
import { IdeaCard } from './Ideas.tsx';
import { date, get, pnlColor, rupee, SETUP_NAMES, signed, type Idea, type Paper, type Summary } from './api.ts';

const JUDGE_AFTER = 30;

export default function PaperView() {
  const [p, setP] = useState<Paper>();
  const [err, setErr] = useState<string>();
  const [only, setOnly] = useState<'all' | 'best'>('all');
  useEffect(() => {
    const load = () => get<Paper>('/api/paper').then((x) => { setP(x); setErr(undefined); }).catch((e: Error) => setErr(e.message));
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  if (err) return <p className="rounded bg-red-900/60 p-2 text-sm">{err}</p>;
  if (!p) return <p className="text-slate-400">Loading…</p>;
  const s = only === 'best' ? p.report.best : p.report.all;
  const closed = only === 'best' ? p.closed.filter((i) => i.best) : p.closed;
  const openPnl = p.open.reduce((a, i) => a + (i.openPnl ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl bg-slate-900 p-1 text-sm">
        {([['all', 'Every idea'], ['best', 'Only the #1 ideas']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setOnly(k)} className={`flex-1 rounded-lg py-1.5 ${only === k ? 'bg-sky-700 font-bold text-white' : 'text-slate-400'}`}>{label}</button>
        ))}
      </div>

      <Verdict s={s} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Closed trades" value={`${s.trades}`} sub={`${s.wins} won · ${s.losses} lost`} />
        <Tile label="Win rate" value={`${s.winRate}%`} sub="after charges" />
        <Tile label="Net P&L after charges" value={signed(s.net)} cls={pnlColor(s.net)} sub={`charges paid ${rupee(s.charges)}`} />
        <Tile label="Profit factor" value={s.profitFactor === null ? '∞' : `${s.profitFactor}`} sub="won ÷ lost, above 1 is good" />
        <Tile label="Average per trade" value={`${s.expectancyR > 0 ? '+' : ''}${s.expectancyR}R`} cls={pnlColor(s.expectancyR)} sub="1R = the planned risk" />
        <Tile label="Worst fall" value={rupee(s.maxDrawdown)} sub="from a high of the running total" />
      </div>

      {only === 'all' && <Equity points={p.report.equity} />}

      {only === 'all' && (
        <section className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-xs">
            <thead className="text-slate-500"><tr className="text-left"><th className="p-2">Setup</th><th className="p-2 text-right">Trades</th><th className="p-2 text-right">Win %</th><th className="p-2 text-right">Avg R</th><th className="p-2 text-right">Net</th></tr></thead>
            <tbody>
              {[['Intraday (all setups)', p.report.intraday], ['Swing (all setups)', p.report.swing]].map(([name, x]) => <Row key={name as string} name={name as string} s={x as Summary} bold />)}
              {p.report.bySetup.map((x) => <Row key={x.setup} name={x.name} s={x} />)}
            </tbody>
          </table>
          {p.report.bySetup.length === 0 && <p className="p-3 text-slate-500">No closed paper trades yet.</p>}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-500">Open on paper ({p.open.length}) {p.open.length > 0 && <span className={`normal-case tracking-normal ${pnlColor(openPnl)}`}>· {signed(Math.round(openPnl))} before charges</span>}</h2>
        {p.open.length ? <div className="space-y-1.5">{p.open.map((i) => <IdeaCard key={i.id} i={i} />)}</div> : <p className="text-sm text-slate-500">Nothing open right now.</p>}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-500">Closed trades</h2>
          <a href="/api/paper/export.csv" className="rounded bg-slate-800 px-2 py-1 text-xs text-slate-300">Download CSV</a>
        </div>
        <div className="space-y-1">{closed.slice(0, 100).map((i) => <ClosedRow key={i.id} i={i} />)}</div>
        {!closed.length && <p className="text-sm text-slate-500">No closed trades yet. Results appear here as the paper trades finish.</p>}
      </section>

      {p.report.byDay.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs">
          <h2 className="mb-2 font-bold uppercase tracking-widest text-slate-500">Day by day</h2>
          {p.report.byDay.map((d) => (
            <div key={d.day} className="flex justify-between border-b border-slate-800/60 py-1 last:border-0"><span>{d.day} · {d.trades} trades</span><b className={pnlColor(d.net)}>{signed(d.net)}</b></div>
          ))}
        </section>
      )}
    </div>
  );
}

function Verdict({ s }: { s: Summary }) {
  let text: string;
  let cls: string;
  if (s.trades < JUDGE_AFTER) {
    text = `Too early to judge: ${s.trades} of at least ${JUDGE_AFTER} closed trades. Early results swing a lot by luck.`;
    cls = 'bg-slate-900 text-slate-300';
  } else if (s.net > 0 && s.expectancyR > 0) {
    text = `Doing well on paper so far: ${s.trades} trades, ${s.winRate}% won, ${signed(s.net)} after charges. Past paper results do not promise future ones.`;
    cls = 'bg-green-400/10 text-green-300';
  } else {
    text = `Not doing well on paper so far: ${s.trades} trades, ${s.winRate}% won, ${signed(s.net)} after charges. Do not trade these ideas with real money.`;
    cls = 'bg-red-400/10 text-red-300';
  }
  return <div className={`rounded-xl p-3 text-sm font-semibold ${cls}`}>{text}</div>;
}

function Tile({ label, value, sub, cls = '' }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-3">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`num text-xl font-extrabold ${cls}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

function Row({ name, s, bold = false }: { name: string; s: Summary; bold?: boolean }) {
  return (
    <tr className={`border-t border-slate-800 ${bold ? 'font-semibold' : ''}`}>
      <td className="p-2">{name}</td><td className="num p-2 text-right">{s.trades}</td><td className="num p-2 text-right">{s.trades ? `${s.winRate}%` : '-'}</td>
      <td className={`num p-2 text-right ${pnlColor(s.expectancyR)}`}>{s.trades ? `${s.expectancyR > 0 ? '+' : ''}${s.expectancyR}R` : '-'}</td>
      <td className={`num whitespace-nowrap p-2 text-right ${pnlColor(s.net)}`}>{s.trades ? signed(s.net) : '-'}</td>
    </tr>
  );
}

function ClosedRow({ i }: { i: Idea }) {
  return (
    <details className="rounded-lg border border-slate-800 bg-slate-900 text-xs">
      <summary className="flex cursor-pointer items-center gap-2 p-2">
        <span className={`w-14 font-bold ${pnlColor(i.netPnl ?? 0)}`}>{(i.netPnl ?? 0) > 0 ? 'WON' : 'LOST'}</span>
        <span className="font-bold">{i.symbol}</span>
        <span className="text-slate-500">{i.side === 'long' ? 'buy' : 'short'} · {i.kind} · {SETUP_NAMES[i.setup]}{i.best ? ' · #1 idea' : ''}</span>
        <span className={`num ml-auto font-bold ${pnlColor(i.netPnl ?? 0)}`}>{signed(i.netPnl ?? 0)}</span>
      </summary>
      <div className="border-t border-slate-800 p-2 text-slate-400">
        {date(i.createdAt)}: score {i.score}, entry {i.entry} stop {i.stop} target {i.target}. Filled {i.fillPrice}, exit {i.exitPrice} ({i.exitReason}). {i.qty} shares, charges {rupee(i.charges ?? 0)}, {i.r}R.
      </div>
    </details>
  );
}

/** Running total of net P&L after each closed trade. */
function Equity({ points }: { points: Array<{ ts: number; total: number }> }) {
  if (points.length < 2) return null;
  const w = 600;
  const h = 120;
  const vals = [0, ...points.map((p) => p.total)];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const y = (v: number) => h - 8 - ((v - lo) / (hi - lo || 1)) * (h - 16);
  const x = (k: number) => (k / (vals.length - 1)) * w;
  const d = vals.map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = vals[vals.length - 1];
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900 p-3">
      <div className="mb-1 flex justify-between text-xs"><span className="font-bold uppercase tracking-widest text-slate-500">Running total after charges</span><b className={pnlColor(last)}>{signed(last)}</b></div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-28 w-full" preserveAspectRatio="none" role="img" aria-label={`Running total of paper results, now ${signed(last)}`}>
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="#363a45" strokeDasharray="4 4" />
        <path d={d} fill="none" stroke={last >= 0 ? '#26a69a' : '#ef5350'} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </section>
  );
}
