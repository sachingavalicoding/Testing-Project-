import { NIFTY_50, NIFTY_100 } from './nifty100.ts';

/** The shares the scanner looks at: the Nifty 50 (the most liquid shares, tight spreads, easy to get in and out). */
export const UNIVERSE: readonly string[] = NIFTY_50;
/** Every share the search and demo prices know */
export const KNOWN: readonly string[] = NIFTY_100;
