import { he } from './dict.he';
import { en } from './dict.en';
export type Lang = 'he' | 'en';
export const DICT: Record<Lang, Record<string, string>> = { he, en };
export function translate(lang: Lang, key: string, v: Record<string, string | number> = {}): string {
  let s: string | undefined;
  if (typeof v.n === 'number') { const c = new Intl.PluralRules(lang).select(v.n); s = DICT[lang][`${key}.${c}`] ?? DICT[lang][`${key}.other`]; }
  s ??= DICT[lang][key] ?? DICT.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
}
export const dir = (l: Lang) => (l === 'he' ? 'rtl' : 'ltr');
export const locale = (l: Lang) => (l === 'he' ? 'he-IL' : 'en-IL');
export const fmtDate = (l: Lang, ms: number, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat(locale(l), { timeZone: 'Asia/Jerusalem', ...o }).format(ms);
export const fmtTime = (l: Lang, ms: number) => new Intl.DateTimeFormat(locale(l), { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
export const fmtMoney = (l: Lang, agorot: number) => new Intl.NumberFormat(locale(l), { style: 'currency', currency: 'ILS' }).format(agorot / 100);
