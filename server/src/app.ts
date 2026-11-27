import { openDb } from './db.ts';
import type { DB } from './db.ts';
import { dispatch } from './core.ts';
import type { Ctx, Reply } from './core.ts';
import './identity.ts';
import './billing.ts';
import './tasks.ts';
import './rewards.ts';
import './social.ts';
import { closeWeeks, generateRecurring, runDeletionJobs } from './tasks.ts';

export interface AppOptions { db?: DB; secret?: string; now?: () => number; priceAgorot?: number }
export function createApp(o: AppOptions = {}) {
  const secret = o.secret ?? process.env.HOMI_SECRET;
  if (!secret || secret.length < 16) throw new Error('HOMI_SECRET (>=16 chars) is required');
  const ctx: Ctx = { db: o.db ?? openDb(), secret, now: o.now ?? Date.now, price: o.priceAgorot ?? 1000, bus: { subscribers: new Set() }, attempts: new Map() };
  return {
    ctx,
    handle(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Reply {
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = v;
      return dispatch(ctx, method, url, h, body);
    },
    runJobs() { return { weeks: closeWeeks(ctx), recurring: generateRecurring(ctx), deletions: runDeletionJobs(ctx) }; },
  };
}
export type App = ReturnType<typeof createApp>;
