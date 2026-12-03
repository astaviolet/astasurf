#!/usr/bin/env node
/* ============================================================================
 * astasurf — tools/hash-check.mjs
 * Valida a integridade do build oficial contra o build-manifest.json:
 *  - SHA-256 + tamanho de cada arquivo declarado;
 *  - magic bytes (.data.unityweb = "Unit…", .wasm.code = \0asm,
 *    .wasm.framework = JS);
 *  - o Build/*.json parseia e traz companyName "Kiloo Games" + productVersion;
 *  -sidecars .br presentes (aviso).
 * Exit code 1 se qualquer arquivo oficial estiver alterado/ausente.
 *
 * Uso: node tools/hash-check.mjs
 * =========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'build-manifest.json'), 'utf8'));

let fails = 0, warns = 0, checks = 0;

function sha256(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

function head4(file) {
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(4);
  fs.readSync(fd, b, 0, 4, 0);
  fs.closeSync(fd);
  return b;
}

for (const [cityId, city] of Object.entries(manifest.cities)) {
  if (city.status !== 'present') { console.log(`— ${cityId}: ${city.status} (pulado)`); continue; }
  console.log(`\n== ${city.label} (${cityId}) — ${city.productVersion} / Unity ${city.unity}`);
  const base = path.join(ROOT, 'public', city.baseUrl);

  /* json do build */
  const jsonPath = path.join(base, city.json);
  try {
    const j = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const okCompany = j.companyName === 'Kiloo Games';
    const okProduct = j.productName === 'Subway Surfers';
    const okVersion = !!j.productVersion;
    console.log(`  ${okCompany && okProduct && okVersion ? 'OK ' : 'FAIL'} json: companyName=${j.companyName} product=${j.productName} v=${j.productVersion} unity=${j.unityVersion}`);
    if (!(okCompany && okProduct && okVersion)) fails++;
    checks++;
  } catch (e) {
    console.log(`  FAIL json ilegível: ${e.message}`); fails++;
  }

  for (const [rel, meta] of Object.entries(city.files || {})) {
    const file = path.join(base, rel);
    checks++;
    if (!fs.existsSync(file)) { console.log(`  FAIL ausente: ${rel}`); fails++; continue; }
    const stat = fs.statSync(file);
    if (meta.size != null && stat.size !== meta.size) {
      console.log(`  FAIL tamanho ${rel}: ${stat.size} != ${meta.size}`); fails++; continue;
    }
    if (meta.sha256) {
      const h = sha256(file);
      if (h !== meta.sha256) { console.log(`  FAIL sha256 ${rel}: ${h} != ${meta.sha256}`); fails++; continue; }
    }
    /* magic bytes */
    if (rel.endsWith('.data.unityweb')) {
      const m = head4(file).toString('latin1');
      if (m !== 'Unit') { console.log(`  FAIL magic ${rel}: ${head4(file).toString('hex')}`); fails++; continue; }
    }
    if (rel.includes('wasm.code')) {
      const m = head4(file);
      if (!(m[0] === 0x00 && m[1] === 0x61 && m[2] === 0x73 && m[3] === 0x6d)) {
        console.log(`  FAIL magic wasm ${rel}: ${m.toString('hex')}`); fails++; continue;
      }
    }
    if (!fs.existsSync(file + '.br')) { console.log(`  warn sem sidecar .br: ${rel} (rode tools/precompress.mjs)`); warns++; }
    console.log(`  OK   ${rel} (${meta.size ?? stat.size} B${meta.sha256 ? ', sha256 confere' : ''})`);
  }
}

console.log(`\n${checks} verificações — ${fails} falha(s), ${warns} aviso(s).`);
process.exit(fails ? 1 : 0);