// Upstox equity charges on NSE, checked on https://upstox.com/brokerage-charges/ (Dec 2026).
// Rates change sometimes: update these numbers if the page shows different ones.
export const INTRADAY_RATES = {
  brokerageFlat: 20, // ₹ per executed order...
  brokeragePct: 0.001, // ...or 0.1% of order value, whichever is lower
  sttBuyPct: 0,
  sttSellPct: 0.00025, // 0.025% on the sell side
  exchangePct: 0.0000307, // NSE transaction charge 0.00307% (from 1 March 2026)
  sebiPct: 0.000001, // ₹10 per crore
  stampBuyPct: 0.00003, // 0.003% on the buy side
  dpSell: 0, // no demat charge intraday
  gstPct: 0.18, // on brokerage + exchange + SEBI + DP
};

export const DELIVERY_RATES = {
  brokerageFlat: 20, // ₹20 per executed order
  brokeragePct: 0.025, // capped at 2.5% for tiny orders
  sttBuyPct: 0.001, // 0.1% on buy and on sell
  sttSellPct: 0.001,
  exchangePct: 0.0000307,
  sebiPct: 0.000001,
  stampBuyPct: 0.00015, // 0.015% on the buy side
  dpSell: 20, // ₹20 per share name per day, on the sell
  gstPct: 0.18,
};

export type ChargeRates = typeof INTRADAY_RATES;
export type Product = 'intraday' | 'delivery';

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * All charges for one full round trip of `qty` shares: bought at `buy` and sold at `sell`
 * (for a short the sell comes first; the charges are the same).
 */
export function roundTripCharges(buy: number, sell: number, qty: number, product: Product = 'intraday'): number {
  const rates: ChargeRates = product === 'delivery' ? DELIVERY_RATES : INTRADAY_RATES;
  const buyValue = buy * qty;
  const sellValue = sell * qty;
  const brokerage =
    Math.min(rates.brokerageFlat, buyValue * rates.brokeragePct) + Math.min(rates.brokerageFlat, sellValue * rates.brokeragePct);
  const stt = Math.round(buyValue * rates.sttBuyPct + sellValue * rates.sttSellPct);
  const exchange = (buyValue + sellValue) * rates.exchangePct;
  const sebi = (buyValue + sellValue) * rates.sebiPct;
  const stamp = Math.round(buyValue * rates.stampBuyPct);
  const gst = (brokerage + exchange + sebi + rates.dpSell) * rates.gstPct;
  return r2(brokerage + stt + exchange + sebi + stamp + rates.dpSell + gst);
}

/** Net profit (negative = loss) of a trade after all charges. `side` long = buy first, short = sell first. */
export function netPnl(entry: number, exit: number, qty: number, side: 'long' | 'short', product: Product): number {
  const gross = side === 'long' ? (exit - entry) * qty : (entry - exit) * qty;
  const [buy, sell] = side === 'long' ? [entry, exit] : [exit, entry];
  return r2(gross - roundTripCharges(buy, sell, qty, product));
}
