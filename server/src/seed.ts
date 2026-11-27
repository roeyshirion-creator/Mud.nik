// Provisions the platform operator. Usage: HOMI_OPERATOR_EMAIL=.. HOMI_OPERATOR_PASSWORD=.. node server/src/seed.ts
import { openDb, q } from './db.ts';
import { hashPassword, newTotpSecret, uid } from './security.ts';
const email = process.env.HOMI_OPERATOR_EMAIL, pw = process.env.HOMI_OPERATOR_PASSWORD;
if (!email || !pw || pw.length < 12) { console.error('Set HOMI_OPERATOR_EMAIL and HOMI_OPERATOR_PASSWORD (>=12 chars)'); process.exit(1); }
const db = openDb(process.env.HOMI_DB ?? 'homi.db');
if (q.get(db, `SELECT 1 FROM operators WHERE email=?`, email)) { console.error('Operator exists'); process.exit(1); }
const secret = newTotpSecret();
q.run(db, `INSERT INTO operators(id,email,pw_hash,totp_secret,created_at) VALUES(?,?,?,?,?)`, uid(), email.toLowerCase(), hashPassword(pw), secret, Date.now());
console.log('Operator created. Add this TOTP secret to an authenticator app (shown once):', secret);
