import { useEffect, useState } from 'react';
import { get, rupee, type Trade } from './api.ts';

interface Totals { trades: number; wins: number; losses: number; winRate: number; net: number; gross: number; charges: number; avgWin: number; avgLoss: number; bestTrade: number; worstTrade: number }
interface Perf { mode: string; totals: Totals; days: Array<Totals & { day: string }>; greenDays: number; redDays: number; trades: Trade[] }

type Range = 'today' | '7' | '30' | 'all';
const RANGES: [Range, string][] = [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['all', 'All time']];

const pnlColor = (n: number) => (n > 0 ? 'text-green-400' : n < 0 ? 'text-red-400' : 'text-slate-300');

/** YYYY-MM-DD in India time, `back` days ago */
function istDay(back = 0): string {
  const d = new Date(Date.now() - back * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

const time = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

function Stat({ label, value, sub, cls = '' }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-xl bg-slate-950/60 p-2.5 ring-1 ring-slate-800">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`num mt-0.5 text-sm font-bold ${cls}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

/** Every finished trade with totals and a day-by-day summary. Paper and real money are shown apart. */
export default function Results() {
  const [mode, setMode] = useState<'paper' | 'real'>('paper');
  const [range, setRange] = useState<Range>('all');
  const [perf, setPerf] = useState<Perf>();
  const [err, setErr] = useState<string>();
  const [show, setShow] = useState(50);

  useEffect(() => {
    const from = range === 'all' ? '' : istDay(range === 'today' ? 0 : Number(range) - 1);
    const load = () =>
      get<Perf>(`/api/performance?mode=${mode}${from ? `&from=${from}` : ''}`)
        .then((p) => { setPerf(p); setErr(undefined); })
        .catch((e) => setErr((e as Error).message));
    setPerf(undefined);
    setShow(50);
    void load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [mode, range]);

  const chip = (on: boolean) => `rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40' : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800'}`;
  const t = perf?.totals;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          <button className={chip(mode === 'paper')} onClick={() => setMode('paper')}>Paper</button>
          <button className={`${chip(mode === 'real')} ${mode === 'real' ? '!bg-red-500/20 !text-red-300 !ring-red-500/40' : ''}`} onClick={() => setMode('real')}>Real money</button>
        </div>
        <div className="flex flex-wrap gap-1">
          {RANGES.map(([k, l]) => <button key={k} className={chip(range === k)} onClick={() => setRange(k)}>{l}</button>)}
        </div>
      </div>

      {err && <div className="rounded bg-red-900/60 p-2 text-sm">{err}</div>}
      {!perf && !err && <p className="text-slate-400">Loading…</p>}

      {perf && t && (
        <>
          {t.trades === 0 ? (
            <p className="rounded-2xl border border-slate-800 bg-slate-900 p-3 text-sm text-slate-400">
              No finished {mode === 'real' ? 'real-money' : 'paper'} trades {range === 'today' ? 'today' : range === 'all' ? 'yet' : 'in this period'}.
            </p>
          ) : (
            <>
              <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3 text-sm">
                You made <b>{t.trades}</b> {mode} trades: <b className="text-green-400">{t.wins} won</b>, <b className="text-red-400">{t.losses} lost</b> ({t.winRate}% won).
                After all charges you are <b className={pnlColor(t.net)}>{t.net >= 0 ? 'up' : 'down'} {rupee(Math.abs(t.net))}</b>.
                {perf.days.length > 1 && <> {perf.greenDays} of {perf.days.length} days ended in profit.</>}
              </section>
              <section className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                <Stat label="Trades" value={String(t.trades)} sub={`${t.wins} won · ${t.losses} lost`} />
                <Stat label="Win rate" value={`${t.winRate}%`} />
                <Stat label="Net (after charges)" value={rupee(t.net)} cls={pnlColor(t.net)} sub={`before charges ${rupee(t.gross)}`} />
                <Stat label="Charges paid" value={rupee(t.charges)} />
                <Stat label="Average win" value={rupee(t.avgWin)} cls="text-green-400" />
                <Stat label="Average loss" value={rupee(t.avgLoss)} cls="text-red-400" />
                <Stat label="Best trade" value={rupee(t.bestTrade)} cls={pnlColor(t.bestTrade)} />
                <Stat label="Worst trade" value={rupee(t.worstTrade)} cls={pnlColor(t.worstTrade)} />
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                <h2 className="mb-2 font-semibold">Day by day</h2>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr><th className="py-1">Day</th><th className="text-right">Trades</th><th className="text-right">Won</th><th className="text-right">Charges</th><th className="text-right">Net</th></tr>
                  </thead>
                  <tbody>
                    {perf.days.map((d) => (
                      <tr key={d.day} className="border-t border-slate-800">
                        <td className="py-1.5">{d.day}</td>
                        <td className="num text-right">{d.trades}</td>
                        <td className="num text-right">{d.wins} ({d.winRate}%)</td>
                        <td className="num text-right text-slate-400">{rupee(d.charges)}</td>
                        <td className={`num text-right font-semibold ${pnlColor(d.net)}`}>{rupee(d.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-semibold">Every trade</h2>
                  <a href={`/api/performance/csv?mode=${mode}`} className="rounded bg-slate-800 px-2 py-1 text-xs text-slate-300">Download all (CSV)</a>
                </div>
                {perf.trades.slice(0, show).map((x) => (
                  <div key={x.id} className="border-t border-slate-800 py-2 text-sm">
                    <div className="flex justify-between">
                      <span className="font-semibold">
                        {x.symbol} × {x.qty} {x.side === 'short' && <span className="rounded bg-red-800 px-1 text-[10px] font-bold">SHORT</span>}
                        <span className="ml-1 text-xs font-normal text-slate-500">{x.day} {time(x.entry_ts)}–{time(x.exit_ts)}</span>
                      </span>
                      <span className={`num whitespace-nowrap pl-2 ${pnlColor(x.net_pnl)}`}>{rupee(x.net_pnl)}</span>
                    </div>
                    <div className="num text-slate-400">{x.side === 'short' ? `sold ${x.entry_price} → bought back ${x.exit_price}` : `bought ${x.entry_price} → sold ${x.exit_price}`} · charges {rupee(x.charges)}</div>
                    <div className="text-xs text-slate-500">In: {x.entry_reason}</div>
                    <div className="text-xs text-slate-500">Out: {x.exit_reason}</div>
                  </div>
                ))}
                {perf.trades.length > show && (
                  <button className="mt-2 w-full rounded bg-slate-800 py-2 text-xs text-slate-300" onClick={() => setShow(show + 100)}>
                    Show more ({perf.trades.length - show} left)
                  </button>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
