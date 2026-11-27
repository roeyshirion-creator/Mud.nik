import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { openDb } from './db.ts';
import { createApp } from './app.ts';
import { entitlementOf } from './core.ts';
import { q } from './db.ts';
import { verifyToken } from './security.ts';

const port = Number(process.env.PORT ?? 8787);
const app = createApp({ db: openDb(process.env.HOMI_DB ?? 'homi.db') });
const webDir = join(import.meta.dirname, '../../web/dist');
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

createServer((req, res) => {
  const url = req.url ?? '/';
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
  // Realtime: server-sent events. Authorization AND entitlement are re-checked on connect and for every event pushed.
  if (req.method === 'GET' && url.startsWith('/api/stream')) {
    const tok = (headers.authorization ?? '').slice(7);
    const p = verifyToken(app.ctx.secret, tok, 'app', Date.now());
    const hid = headers['x-household'];
    const mem = p && hid ? q.get(app.ctx.db, `SELECT m.user_id FROM memberships m WHERE m.user_id=? AND m.household_id=? AND m.status='active'`, p.sub, hid) : null;
    if (!mem) { res.writeHead(401).end(); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const sub = (e: { householdId: string; type: string; data: any }) => {
      const h = q.get(app.ctx.db, `SELECT * FROM households WHERE id=?`, hid)!;
      const still = q.get(app.ctx.db, `SELECT 1 FROM memberships WHERE user_id=? AND household_id=? AND status='active'`, p!.sub, hid);
      if (e.householdId !== hid) return;
      if (!still || !entitlementOf(h, Date.now()).ok) { res.end(); app.ctx.bus.subscribers.delete(sub); return; } // revoke on lapse / removal
      res.write(`data: ${JSON.stringify({ type: e.type })}\n\n`); // signal only; client re-fetches through authorized endpoints
    };
    app.ctx.bus.subscribers.add(sub);
    req.on('close', () => app.ctx.bus.subscribers.delete(sub));
    res.write(': ok\n\n');
    return;
  }
  if (url.startsWith('/api/') || url.startsWith('/admin-api/')) {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > 256_000) req.destroy(); else chunks.push(c); });
    req.on('end', () => {
      let body: unknown = {};
      try { if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString()); } catch { res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"code":"invalid_json"}}'); return; }
      const out = app.handle(req.method ?? 'GET', url, body, headers);
      res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(out.body));
    });
    return;
  }
  // static PWA
  let file = normalize(join(webDir, url.split('?')[0]));
  if (!file.startsWith(webDir) || !existsSync(file) || statSync(file).isDirectory()) file = join(webDir, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end('web build missing: run npm run build:web'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" }).end(readFileSync(file));
}).listen(port, () => console.log(`Homi API on http://localhost:${port}`));
setInterval(() => { try { app.runJobs(); } catch (e: any) { console.error('job failed', e?.message); } }, 60_000).unref();
