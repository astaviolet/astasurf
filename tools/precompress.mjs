#!/usr/bin/env node
/* ============================================================================
 * astasurf — tools/precompress.mjs
 * Gera sidecars Brotli (.br) para os arquivos pesados do build.
 *
 * IMPORTANTE (regra "puro e real"): os .br são arquivos NOVOS, separados —
 * os originais .unityweb/.js nunca são tocados. O transporte (service worker
 * ou tools/serve.mjs) decide usar o .br; o jogo sempre recebe os bytes
 * originais, verificados por SHA-256 no build-manifest.json.
 *
 * Uso: node tools/precompress.mjs [--dir public/build] [--force]
 * =========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dirArg = args.includes('--dir') ? args[args.indexOf('--dir') + 1] : 'public/build';
const force = args.includes('--force');
const DIR = path.resolve(ROOT, dirArg);

const EXT_OK = ['.unityweb', '.js', '.wasm', '.json', '.css'];

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

let totalRaw = 0, totalBr = 0, n = 0;
console.log(`precompress: ${DIR}`);
for (const file of walk(DIR)) {
  const ext = path.extname(file).toLowerCase();
  if (!EXT_OK.includes(ext)) continue;
  if (file.endsWith('.br')) continue;
  const brPath = file + '.br';
  if (fs.existsSync(brPath) && !force) { console.log(`  skip (já existe): ${path.relative(ROOT, brPath)}`); continue; }
  const buf = fs.readFileSync(file);
  const t0 = Date.now();
  const br = zlib.brotliCompressSync(buf, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 10,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length
    }
  });
  fs.writeFileSync(brPath, br);
  totalRaw += buf.length; totalBr += br.length; n++;
  const pct = buf.length ? (100 - (br.length * 100) / buf.length).toFixed(1) : '0';
  console.log(`  ${path.relative(ROOT, file)}  ${buf.length} -> ${br.length} B  (-${pct}%)  ${Date.now() - t0}ms`);
}
console.log(`\n${n} sidecars .br: ${(totalRaw / 1048576).toFixed(2)} MB -> ${(totalBr / 1048576).toFixed(2)} MB (-${totalRaw ? (100 - totalBr * 100 / totalRaw).toFixed(1) : 0}%)`);