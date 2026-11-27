import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '../../web/src/dict.en.ts';
import { he } from '../../web/src/dict.he.ts';

const root = join(import.meta.dirname, '../../web/src');
const files: string[] = [];
(function walk(d: string) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !f.startsWith('dict.') && files.push(p); } })(root);
const base = (k: string) => k.replace(/\.(one|two|other)$/, '');

test('i18n: he and en define the same keys (plural forms may differ)', () => {
  const a = new Set(Object.keys(en).map(base)), b = new Set(Object.keys(he).map(base));
  assert.deepEqual([...a].filter((k) => !b.has(k)), [], 'missing in Hebrew');
  assert.deepEqual([...b].filter((k) => !a.has(k)), [], 'missing in English');
});
test('i18n: every static t(\'key\') used in the UI exists in both languages', () => {
  const used = new Set<string>();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
  const keys = new Set(Object.keys(en).map(base));
  assert.deepEqual([...used].filter((k) => !keys.has(k)).sort(), []);
});
test('UI source contains no emoji characters (spec: no emoji UI)', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  for (const f of [...files, join(root, 'dict.en.ts'), join(root, 'dict.he.ts')]) assert.ok(!emoji.test(readFileSync(f, 'utf8')), f);
});
