import type { IdeaKind, ScorePart, SetupId, Side } from './types.ts';

/** An idea found on the chart, before news, track record and size are added. */
export interface Candidate {
  kind: IdeaKind;
  side: Side;
  symbol: string;
  setup: SetupId;
  entry: number;
  stop: number;
  target: number;
  /** Price when it was found */
  ltp: number;
  reasons: string[];
  invalidIf: string[];
  /** Chart points (out of 75); news (15) and track record (10) are added later */
  parts: ScorePart[];
}

export const part = (label: string, points: number, max: number, note: string): ScorePart => ({ label, points: Math.round(points), max, note });
