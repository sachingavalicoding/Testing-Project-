import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Idea } from '../ideas/types.ts';

export interface EventRow {
  id?: number;
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

/**
 * Small SQLite store using Node's built-in sqlite (no native build). Every idea is one row; the paper trade of the idea
 * lives in the same row. Tables of the old app (trades, candles...) are left alone in an existing database, never deleted.
 */
export class Db {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ideas (
        id TEXT PRIMARY KEY, day TEXT NOT NULL, created_at INTEGER NOT NULL, kind TEXT NOT NULL, symbol TEXT NOT NULL,
        setup TEXT NOT NULL, status TEXT NOT NULL, demo INTEGER NOT NULL, data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ideas_status ON ideas(status);
      CREATE INDEX IF NOT EXISTS ideas_day ON ideas(day);
    `);
  }

  getSetting(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  log(level: EventRow['level'], message: string): void {
    this.db.prepare('INSERT INTO events (ts, level, message) VALUES (?, ?, ?)').run(Date.now(), level, message);
  }

  recentEvents(limit = 100): EventRow[] {
    return this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(limit) as unknown as EventRow[];
  }

  saveIdea(i: Idea): void {
    const { ltp: _l, openPnl: _o, ...keep } = i;
    this.db
      .prepare(
        `INSERT INTO ideas (id, day, created_at, kind, symbol, setup, status, demo, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, data = excluded.data`,
      )
      .run(i.id, i.day, i.createdAt, i.kind, i.symbol, i.setup, i.status, i.demo ? 1 : 0, JSON.stringify(keep));
  }

  hasIdea(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM ideas WHERE id = ?').get(id) !== undefined;
  }

  private rows(sql: string, ...args: Array<string | number>): Idea[] {
    return (this.db.prepare(sql).all(...args) as unknown as Array<{ data: string }>).map((r) => JSON.parse(r.data) as Idea);
  }

  /** Ideas still waiting for their entry, or open on paper. */
  liveIdeas(): Idea[] {
    return this.rows("SELECT data FROM ideas WHERE status IN ('waiting', 'open') ORDER BY created_at");
  }

  /** Closed paper trades (won, lost, closed at the time limit), newest first. */
  closedIdeas(demo: boolean, limit = 5000): Idea[] {
    return this.rows("SELECT data FROM ideas WHERE status IN ('won', 'lost', 'timeout') AND demo = ? ORDER BY created_at DESC LIMIT ?", demo ? 1 : 0, limit);
  }

  /** Every idea of the last `limit`, newest first (also the ones that never triggered). */
  recentIdeas(demo: boolean, limit = 300): Idea[] {
    return this.rows('SELECT data FROM ideas WHERE demo = ? ORDER BY created_at DESC LIMIT ?', demo ? 1 : 0, limit);
  }

  close(): void {
    this.db.close();
  }
}
