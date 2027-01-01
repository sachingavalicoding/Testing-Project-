import { useEffect, useState } from 'react';
import { get, put, time, type EventRow, type Settings } from './api.ts';

const FIELDS: Array<[keyof Settings, string, string]> = [
  ['capital', 'Paper capital (₹)', 'Money one idea may use. Swing uses cash only; intraday uses cash times the leverage below.'],
  ['riskPerTrade', 'Risk per intraday idea (₹)', 'Loss at the stop, charges included. Every idea uses the same risk so results compare fairly. Small amounts lose a big share to the ₹20 brokerage.'],
  ['swingRiskPerTrade', 'Risk per swing idea (₹)', 'Delivery costs more (0.1% STT each way, ₹20 per order, ₹20 DP charge), so swing ideas need a bigger size to be worth taking.'],
  ['intradayLeverage', 'Intraday leverage (x)', 'Upstox gives about 5x on Nifty 100 shares intraday.'],
  ['minScore', 'Minimum score to show an idea', 'Out of 100.'],
  ['bestMinScore', 'Minimum score for the "best idea"', 'Below this, the app says "no strong idea right now".'],
];

export default function SettingsView() {
  const [s, setS] = useState<Settings>();
  const [msg, setMsg] = useState<string>();
  const [events, setEvents] = useState<EventRow[]>([]);
  useEffect(() => {
    get<{ settings: Settings }>('/api/settings').then((r) => setS(r.settings)).catch((e: Error) => setMsg(e.message));
    get<EventRow[]>('/api/events').then(setEvents).catch(() => undefined);
  }, []);
  if (!s) return <p className="text-slate-400">{msg ?? 'Loading…'}</p>;
  const save = async () => {
    try {
      const r = await put<{ settings: Settings }>('/api/settings', s);
      setS(r.settings);
      setMsg('Saved. New ideas use these values.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="font-semibold">Paper trading</h2>
        <p className="text-xs text-slate-400">This app never places real orders. It has no order code at all: it only reads prices from Upstox.</p>
        {FIELDS.map(([k, label, help]) => (
          <label key={k} className="block text-sm">
            <span className="text-slate-300">{label}</span>
            <input type="number" value={s[k] as number} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} className="mt-1 w-full rounded bg-slate-800 px-3 py-2" />
            <span className="text-[11px] text-slate-500">{help}</span>
          </label>
        ))}
        <Toggle label="Take every idea on paper automatically" on={s.paperAuto} set={(v) => setS({ ...s, paperAuto: v })} />
        <Toggle label="Intraday short ideas (sell first, buy back the same day)" on={s.allowShorts} set={(v) => setS({ ...s, allowShorts: v })} />
        <button onClick={save} className="w-full rounded bg-sky-700 py-2 font-bold">Save</button>
        {msg && <p className="text-sm text-slate-300">{msg}</p>}
      </section>
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs">
        <h2 className="mb-2 text-sm font-semibold">Activity log</h2>
        {events.map((e) => <div key={e.id} className={e.level === 'warn' ? 'text-amber-300' : 'text-slate-400'}>{time(e.ts)} {e.message}</div>)}
        {!events.length && <p className="text-slate-500">Nothing yet.</p>}
      </section>
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-300">{label}</span>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-5 w-5" />
    </label>
  );
}
