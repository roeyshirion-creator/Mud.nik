/** Timezone-safe calendar math without dependencies (Intl based). */
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    fmtCache.set(tz, f);
  }
  return f;
}
export interface Parts { y: number; m: number; d: number; h: number; mi: number; s: number }
export function tzParts(ms: number, tz: string): Parts {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour === 24 ? 0 : o.hour, mi: o.minute, s: o.second };
}
function offsetAt(ms: number, tz: string): number {
  const p = tzParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
/** Local wall time in tz -> UTC ms (DST-safe; nonexistent times shift forward). */
export function zonedToUtc(p: Parts, tz: string): number {
  const guess = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  let t = guess - offsetAt(guess, tz);
  t = guess - offsetAt(t, tz);
  return t;
}
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** One calendar month later in the household timezone, clamping the day (Jan 31 -> Feb 28/29). */
export function addMonthLocal(ms: number, tz: string): number {
  const p = tzParts(ms, tz);
  let y = p.y, m = p.m + 1;
  if (m > 12) { m = 1; y++; }
  return zonedToUtc({ ...p, y, m, d: Math.min(p.d, daysInMonth(y, m)) }, tz);
}
/** Start of the competition week (Sunday 00:00 local). */
export function weekStart(ms: number, tz: string): number {
  const p = tzParts(ms, tz);
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d - wd));
  return zonedToUtc({ y: base.getUTCFullYear(), m: base.getUTCMonth() + 1, d: base.getUTCDate(), h: 0, mi: 0, s: 0 }, tz);
}
export function addDaysLocal(ms: number, days: number, tz: string): number {
  const p = tzParts(ms, tz);
  const b = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return zonedToUtc({ y: b.getUTCFullYear(), m: b.getUTCMonth() + 1, d: b.getUTCDate(), h: p.h, mi: p.mi, s: p.s }, tz);
}

export interface Recurrence { freq: 'daily' | 'weekdays' | 'weekly' | 'monthly'; time: string; byWeekday?: number[]; dayOfMonth?: number; until?: number; tz?: string }
/** Next n occurrences strictly after `after`. weekdays = Mon-Fri; weekly uses byWeekday (0=Sun). Missed occurrences are never back-filled. */
export function nextOccurrences(rule: Recurrence, after: number, tz: string, n: number): number[] {
  const [hh, mm] = rule.time.split(':').map(Number);
  const start = tzParts(after, tz);
  const out: number[] = [];
  for (let i = 0; i < 800 && out.length < n; i++) {
    const day = new Date(Date.UTC(start.y, start.m - 1, start.d + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate(), wd = day.getUTCDay();
    let ok = false;
    if (rule.freq === 'daily') ok = true;
    else if (rule.freq === 'weekdays') ok = wd >= 1 && wd <= 5;
    else if (rule.freq === 'weekly') ok = (rule.byWeekday ?? []).includes(wd);
    else if (rule.freq === 'monthly') ok = d === Math.min(rule.dayOfMonth ?? 1, daysInMonth(y, m));
    if (!ok) continue;
    const t = zonedToUtc({ y, m, d, h: hh, mi: mm, s: 0 }, tz);
    if (t <= after) continue;
    if (rule.until && t > rule.until) break;
    out.push(t);
  }
  return out;
}
