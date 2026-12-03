#!/usr/bin/env node
/* ============================================================================
 * astasurf — tools/smoke-test.mjs
 * Validações estáticas sem browser (o que dá para garantir fora do aparelho):
 *  1. sintaxe (node --check) de todo JS da camada de mod + sw.js;
 *  2. hashes/magic do build oficial (delega ao hash-check.mjs);
 *  3. manifest parseia; toda cidade "present" tem arquivos em disco;
 *  4. index.html referencia css/js existentes;
 *  5. jsons do build parseiam e trazem Kiloo Games / Subway Surfers.
 * Exit 1 se qualquer falha.
 * =========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const ok = (m) => console.log('  OK   ' + m);
const bad = (m) => { console.log('  FAIL ' + m); fails++; };

console.log('== 1. sintaxe JS (node --check)');
const jsFiles = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (ent.name !== 'build') walk(p); continue; }
    if (p.endsWith('.js') || p.endsWith('.mjs')) jsFiles.push(p);
  }
})(path.join(ROOT, 'public', 'js'));
jsFiles.push(path.join(ROOT, 'public', 'sw.js'));
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status === 0) ok(path.relative(ROOT, f));
  else bad(path.relative(ROOT, f) + ' :: ' + (r.stderr || '').split('\n')[0]);
}

console.log('\n== 2. integridade do build oficial (hash-check)');
const r2 = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'hash-check.mjs')], { encoding: 'utf8' });
console.log(r2.stdout.trim().split('\n').slice(-3).join('\n'));
if (r2.status !== 0) { bad('hash-check reportou falhas (veja acima)'); fails++; } else ok('hash-check passou');

console.log('\n== 3. manifest ↔ disco');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'build-manifest.json'), 'utf8'));
ok('build-manifest.json parseia');
for (const [id, c] of Object.entries(manifest.cities)) {
  if (c.status !== 'present') continue;
  for (const rel of Object.keys(c.files || {})) {
    const p = path.join(ROOT, 'public', c.baseUrl, rel);
    if (!fs.existsSync(p)) bad(`${id}: arquivo ausente ${rel}`);
  }
  ok(`${id}: todos os arquivos declarados existem`);
}

console.log('\n== 4. shell (index.html ↔ assets)');
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('http') && !u.startsWith('#'));
for (const ref of refs) {
  const clean = ref.split('?')[0].split('#')[0]; /* ignora cache-busting ?v=N */
  if (!clean) continue;
  const p = path.join(ROOT, 'public', clean);
  if (fs.existsSync(p)) ok(ref); else bad('referência quebrada: ' + ref);
}

console.log('\n== 5. jsons dos builds');
for (const [id, c] of Object.entries(manifest.cities)) {
  if (c.status !== 'present') continue;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', c.baseUrl, c.json), 'utf8'));
    if (j.companyName === 'Kiloo Games' && j.productName === 'Subway Surfers' && j.productVersion) {
      ok(`${id}: ${j.productVersion} / ${j.unityVersion} / Kiloo Games`);
    } else bad(`${id}: json inesperado ${JSON.stringify(j).slice(0, 120)}`);
  } catch (e) { bad(`${id}: json ilegível (${e.message})`); }
}

console.log(`\n${fails === 0 ? 'PASS ✅' : 'FAIL ❌ (' + fails + ' falhas)'}`);
process.exit(fails ? 1 : 0);