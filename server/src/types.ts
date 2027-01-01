export interface Quote {
  symbol: string;
  ltp: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  /** epoch ms */
  ts: number;
}

export interface Candle {
  /** epoch ms of candle start */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
