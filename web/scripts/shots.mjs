// Reference screenshots (390x844, plus 320/430 layout checks) + automatic accessibility/layout assertions.
// Requires: server running with demo data (see README). Usage: node web/scripts/shots.mjs
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { totp } from '../../server/src/security.ts';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const demo = JSON.parse(readFileSync(process.env.HOMI_DB_JSON ?? '/tmp/claude-0/demo.db.json', 'utf8'));
const OUT = new URL('../screenshots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const post = async (u, b, h = {}) => (await fetch(BASE + u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) })).json();
const login = async (email) => (await post('/api/auth/login', { email, password: demo.password })).token;
const adminTok = async () => { const l = await post('/admin-api/login', { email: 'operator@demo.test', password: 'operator-demo-pass' }); return (await post('/admin-api/mfa', { mfaToken: l.mfaToken, code: totp(demo.totpSecret, Date.now()) })).token; };

const who = { dana: await login(demo.emails.dana), roi: await login(demo.emails.roi), itai: await login(demo.emails.itai), noa: await login(demo.emails.noa), gal: await login(demo.emails.gal) };
const admin = await adminTok();
const hh = demo.households;
// [file, who, household, route, lang]
const S = [
  ['S01-welcome', null, null, '/', 'he'], ['S01-welcome-en', null, null, '/', 'en'], ['S02-age-gate', null, null, '/age', 'he'], ['S03-guardian-consent', null, null, '/consent', 'he'], ['S04-login', null, null, '/login', 'he'], ['S05-recovery', null, null, '/recover', 'he'], ['S06-join', null, null, '/join', 'he'],
  ['S07-payment-request', 'gal', hh.azulay, '/home', 'he'], ['S09-expired', 'noa', hh.levi, '/home', 'he'],
  ['S10-child-home', 'itai', hh.cohen, '/home', 'he'], ['S10-child-home-en', 'itai', hh.cohen, '/home', 'en'], ['S11-parent-home', 'dana', hh.cohen, '/home', 'he'], ['S11-parent-home-en', 'dana', hh.cohen, '/home', 'en'],
  ['S12-my-tasks', 'itai', hh.cohen, '/tasks', 'he'], ['S13-open-tasks', 'roi', hh.cohen, '/tasks?s=open', 'he'], ['S15-task-editor', 'dana', hh.cohen, '/task-new', 'he'], ['S19-approvals', 'dana', hh.cohen, '/approvals', 'he'], ['S20-approval-detail', 'dana', hh.cohen, '/approval/' + demo.taskPending, 'he'],
  ['S21-leaderboard', 'roi', hh.cohen, '/leaderboard', 'he'], ['S23-rewards', 'itai', hh.cohen, '/rewards', 'he'], ['S24-reward-proposal', 'itai', hh.cohen, '/reward-propose', 'he'], ['S27-coupons', 'itai', hh.cohen, '/coupons?x=1', 'he'],
  ['S31-chat-inbox', 'dana', hh.cohen, '/chat', 'he'], ['S32-chat-thread', 'itai', hh.cohen, '/thread/' + demo.conv, 'he'], ['S32-chat-thread-en', 'itai', hh.cohen, '/thread/' + demo.conv, 'en'],
  ['S35-calendar', 'dana', hh.cohen, '/calendar', 'he'], ['S37-event-editor', 'dana', hh.cohen, '/event-new', 'he'], ['S40-notifications', 'dana', hh.cohen, '/notifications', 'he'], ['S42-shopping', 'roi', hh.cohen, '/shopping', 'he'],
  ['S44-family', 'dana', hh.cohen, '/family', 'he'], ['S45-invitation', 'dana', hh.cohen, '/invite', 'he'], ['S46-privacy', 'itai', hh.cohen, '/privacy', 'he'], ['S48-support', 'itai', hh.cohen, '/support', 'he'], ['More', 'dana', hh.cohen, '/more', 'he'],
  ['S49-admin-signin', 'admin', null, '/admin', 'he'], ['S50-admin-overview', 'admin', null, '/admin/overview', 'he'], ['S51-admin-directory', 'admin', null, '/admin/directory', 'he'], ['S52-admin-create', 'admin', null, '/admin/create', 'he'], ['S53-admin-detail', 'admin', hh.cohen, '/admin/h/' + hh.cohen, 'he'], ['S58-admin-audit', 'admin', null, '/admin/audit', 'he'], ['S59-admin-revenue', 'admin', null, '/admin/revenue', 'he'],
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const report = [];
for (const [file, role, household, route, lang] of S) {
  for (const width of file === 'S10-child-home' || file === 'S11-parent-home' || file === 'S32-chat-thread' ? [320, 390, 430] : [390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, locale: lang === 'he' ? 'he-IL' : 'en-US' });
    await ctx.addInitScript(({ token, adminToken, household, lang }) => {
      try { localStorage.setItem('homi.lang', lang); if (token) localStorage.setItem('homi.token', token); if (adminToken) localStorage.setItem('homi.admin', adminToken); if (household) localStorage.setItem('homi.household', household); } catch {}
    }, { token: role && role !== 'admin' ? who[role] : null, adminToken: role === 'admin' ? admin : null, household: role === 'admin' ? null : household, lang });
    const page = await ctx.newPage();
    const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}/?ref=1#${route}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      const small = [...document.querySelectorAll('button, a, input:not([type=checkbox]), select, textarea, [role=tab]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5) && !e.classList.contains('sr'); }).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30));
      const unlabeled = [...document.querySelectorAll('button, input, select, textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !(e.getAttribute('aria-label') || e.textContent?.trim() || (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.closest('label')); }).length;
      return { overflowX: de.scrollWidth > de.clientWidth + 1, small, unlabeled, dir: de.dir, lang: de.lang, h1: document.querySelector('h1')?.textContent ?? null, emoji: /[\u{1F300}-\u{1FAFF}]/u.test(document.body.innerText) };
    });
    if (width === 390) await page.screenshot({ path: `${OUT}${file}.png`, fullPage: false });
    report.push({ file, width, ...m, errors });
    await ctx.close();
  }
}
await browser.close();
writeFileSync(OUT + 'report.json', JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.overflowX || r.small.length || r.unlabeled || r.errors.length || r.emoji);
console.log(`captured ${report.length} views, ${bad.length} with findings`);
for (const r of bad) console.log(r.file, r.width, JSON.stringify({ overflowX: r.overflowX, small: r.small, unlabeled: r.unlabeled, errors: r.errors.slice(0, 2), emoji: r.emoji }));
