import { describe, expect, it } from 'vitest';
import { adx, atr, macd } from '../src/lib/indicators.ts';
import type { Candle, Quote } from '../src/types.ts';

const bar = (c: number, w = 0.2) => ({ h: c + w, l: c - w, c });
const trend = (n: number, step: number) => Array.from({ length: n }, (_, i) => bar(100 + i * step));
const flat = (n: number) => Array.from({ length: n }, (_, i) => bar(100 + (i % 2 ? 0.1 : -0.1)));

describe('atr / adx / macd', () => {
  it('atr is the normal candle range', () => {
    expect(atr(Array.from({ length: 30 }, () => bar(100, 0.5)))!).toBeCloseTo(1, 5);
    expect(atr([bar(1)])).toBeUndefined();
  });
  it('adx is high in a clean trend (either way) and low when sideways', () => {
    expect(adx(trend(60, 0.3))!).toBeGreaterThan(40);
    expect(adx(trend(60, -0.3))!).toBeGreaterThan(40);
    expect(adx(flat(60))!).toBeLessThan(15);
    expect(adx(flat(10))).toBeUndefined();
  });
  it('macd histogram is positive when price accelerates up and negative when it falls', () => {
    const up = Array.from({ length: 60 }, (_, i) => 100 + i * i * 0.01);
    expect(macd(up)!.hist).toBeGreaterThan(0);
    expect(macd(up.map((v) => 200 - v))!.hist).toBeLessThan(0);
    expect(macd([1, 2, 3])).toBeUndefined();
  });
});

