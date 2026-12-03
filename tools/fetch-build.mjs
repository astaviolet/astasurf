#!/usr/bin/env node
/* ============================================================================
 * astasurf — tools/fetch-build.mjs
 * Baixa um build de cidade dos espelhos GitHub para public/build/<cidade>/,
 * valida (tamanho + magic bytes + sha256 local) e ATUALIZA o
 * build-manifest.json (status -> present).
 *
 * A tool resolve as URLs (dataUrl/wasmCodeUrl/wasmFrameworkUrl) a partir do
 * PRÓPRIO json do build e preserva o layout relativo — inclusive arquivos
 * ../shared/ (vao para public/build/shared/, compartilhados entre cidades).
 *
 * Uso:
 *   node tools/fetch-build.mjs --list
 *   node tools/fetch-build.mjs --city beijing
 *   node tools/fetch-build.mjs --city X --repo owner/repo --branch main --json caminho/no/repo.json
 *   node tools/fetch-build.mjs --city X --with-asm     (inclui fallback asm.js se existir)
 *
 * Ambiente: GITHUB_TOKEN ou GH_TOKEN (opcional; sobe o rate limit da API).
 * Sem token funciona, mas a API pública limita ~60 req/h.
 * =========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = path.join(ROOT, 'public', 'build-manifest.json');
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;

const args = process.argv.slice(2);
function argVal(name) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
}
const has = (name) => args.includes('--' + name);

function apiHeaders(accept) {
  const h = { Accept: accept, 'User-Agent': 'astasurf-fetch-build' };
  if (TOKEN) h.Authorization = 'Bearer ' + TOKEN;
  return h;
}

async function ghJson(urlStr) {
  const r = await fetch(urlStr, { headers: apiHeaders('application/vnd.github+json') });
  if (!r.ok) throw new Error(`API ${urlStr} -> HTTP ${r.status} ${r.statusText}`);
  return r.json();
}

async function blobRaw(repo, sha) {
  const r = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${sha}`, {
    headers: apiHeaders('application/vnd.github.raw')
  });
  if (!r.ok) throw new Error(`blob ${sha} (${repo}) -> HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return buf;
}

async function treeMap(repo, branch) {
  const j = await ghJson(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (j.truncated) console.warn(`  [warn] tree truncado para ${repo}@${branch} — algumas rotas podem não aparecer`);
  const map = new Map();
  for (const t of j.tree || []) if (t.type === 'blob') map.set(t.path, { sha: t.sha, size: t.size });
  return map;
}

function relResolve(baseDir, relUrl) {
  /* resolve "../shared/x" a partir de "game-assets/builds/beijing/" */
  const clean = relUrl.split('?')[0].split('#')[0];
  const parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function stripQuery(u) { return (u || '').split('?')[0].split('#')[0]; }

function magicOk(localPath, relName) {
  const fd = fs.openSync(localPath, 'r');
  const b = Buffer.alloc(8);
  fs.readSync(fd, b, 0, 8, 0);
  fs.closeSync(fd);
  if (/\.data\.unityweb$/.test(relName)) return b.toString('latin1', 0, 4) === 'Unit';
  if (/wasm\.code/.test(relName)) return b[0] === 0x00 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d;
  return true;
}

function sha256Buf(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  if (has('list')) {
    console.log('cidades no build-manifest.json:');
    for (const [id, c] of Object.entries(manifest.cities)) {
      console.log(`  ${id.padEnd(14)} ${String(c.status).padEnd(18)} ${c.label || ''} ${c.productVersion || ''} unity=${c.unity || '?'}${c.recipe ? '  repo=' + c.recipe.repo : ''}`);
    }
    return;
  }

  const cityId = argVal('city');
  if (!cityId) { console.error('uso: --city <id> (ou --list). recipes: build-manifest.json'); process.exit(2); }
  const entry = manifest.cities[cityId];
  if (!entry) { console.error(`cidade "${cityId}" não está no manifest. Adicione um recipe ou use --repo/--json.`); process.exit(2); }
  if (entry.status === 'present') { console.log(`cidade "${cityId}" já está presente (rode tools/hash-check.mjs para validar).`); return; }

  const recipe = entry.recipe || {};
  const repo = argVal('repo') || recipe.repo;
  const branch = argVal('branch') || recipe.branch || 'main';
  let jsonRepoPath = argVal('json') || recipe.json || recipe.jsonPattern || null;
  if (!repo) { console.error('sem repo: adicione recipe { repo, branch, json } ao manifest ou use --repo.'); process.exit(2); }

  console.log(`baixando "${cityId}" de ${repo}@${branch}…`);
  const tree = await treeMap(repo, branch);
  console.log(`  tree: ${tree.size} blobs`);

  if (!jsonRepoPath) {
    /* autodiscover: <city>.alt.json ou <city>.json em game-assets/builds/<city>/ */
    const cands = [...tree.keys()].filter(p => new RegExp(`^game-assets/builds/${cityId}/[^/]+\\.alt?\\.json$`).test(p) || p.endsWith(`/${cityId}.alt.json`) || p.endsWith(`/${cityId}.json`));
    jsonRepoPath = cands.find(p => p.endsWith('.alt.json')) || cands[0];
    if (!jsonRepoPath) { console.error('não achei json de build no tree; candidates: ' + cands.slice(0, 10).join(', ')); process.exit(1); }
  }
  const jsonBlob = tree.get(jsonRepoPath);
  if (!jsonBlob) { console.error(`json não achado no tree: ${jsonRepoPath}`); process.exit(1); }

  const jsonBuf = await blobRaw(repo, jsonBlob.sha);
  const buildJson = JSON.parse(jsonBuf.toString('utf8'));
  console.log(`  build json: ${buildJson.productName} ${buildJson.productVersion} (unity ${buildJson.unityVersion}, ${buildJson.companyName})`);
  if (buildJson.companyName !== 'Kiloo Games') console.warn('  [warn] companyName inesperado:', buildJson.companyName);

  const jsonDir = path.posix.dirname(jsonRepoPath); /* ex.: game-assets/builds/beijing */
  const cityLocalDir = path.join(ROOT, 'public', 'build', cityId);
  fs.mkdirSync(cityLocalDir, { recursive: true });

  /* URLs de runtime a resolver (asm opcional) */
  const wanted = ['dataUrl', 'wasmCodeUrl', 'wasmFrameworkUrl'];
  if (buildJson.wasmMemoryUrl) wanted.push('wasmMemoryUrl');
  if (has('with-asm')) wanted.push('asmCodeUrl', 'asmMemoryUrl', 'asmFrameworkUrl');

  const downloads = []; /* {repoPath, urlField, localRel} */
  const jsonLocalRel = path.posix.relative(cityLocalDir.split(path.sep).join('/'), path.join(cityLocalDir, path.basename(jsonRepoPath)).split(path.sep).join('/'));
  downloads.push({ repoPath: jsonRepoPath, field: '(json)', localRel: path.basename(jsonRepoPath) });

  for (const field of wanted) {
    const u = buildJson[field];
    if (!u) continue;
    if (/^https?:\/\//i.test(u)) { console.warn(`  [warn] ${field} é externo (${u}) — pulado`); continue; }
    const repoPath = relResolve(jsonDir, stripQuery(u));
    const blob = tree.get(repoPath);
    if (!blob) {
      if (has('with-asm') && /asm/.test(field)) { console.warn(`  [warn] ${field} -> ${repoPath} não existe no tree (asm.js indisponível — ok, wasm é o caminho)`); continue; }
      console.error(`  [fail] ${field} -> ${repoPath} não achado no tree`); process.exit(1);
    }
    /* destino local: mesmo caminho relativo a partir do dir do json */
    const relFromJsonDir = path.posix.relative(jsonDir, repoPath); /* ex.: ../shared/x ou y */
    let localRel;
    if (relFromJsonDir.startsWith('..')) {
      /* vai para public/build/<...> compartilhado: normaliza a partir de public/build/ */
      const norm = path.posix.normalize(path.posix.join('.', relFromJsonDir));
      localRel = path.posix.join('__BUILD_ROOT__', norm);
    } else {
      localRel = relFromJsonDir;
    }
    downloads.push({ repoPath, field, localRel, size: blob.size, sha: blob.sha });
  }

  /* baixa tudo */
  const filesMap = {};
  let totalBytes = 0;
  for (const d of downloads) {
    let localPath;
    if (d.localRel.startsWith('__BUILD_ROOT__')) {
      localPath = path.join(ROOT, 'public', 'build', d.localRel.replace('__BUILD_ROOT__/', ''));
    } else {
      localPath = path.join(cityLocalDir, d.localRel);
    }
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    const blobInfo = tree.get(d.repoPath);
    process.stdout.write(`  ↓ ${d.repoPath} (${blobInfo ? Math.round(blobInfo.size / 104857) / 10 : '?'} MB) … `);
    const buf = await blobRaw(repo, blobInfo.sha);
    if (blobInfo && blobInfo.size && buf.length !== blobInfo.size) {
      console.log(`FALHOU tamanho ${buf.length} != ${blobInfo.size}`); process.exit(1);
    }
    const relName = path.basename(localPath);
    if (!magicOk(localPath, relName)) { console.log('FALHOU magic bytes'); process.exit(1); }
    fs.writeFileSync(localPath, buf);
    const h = sha256Buf(buf);
    totalBytes += buf.length;
    filesMap[path.posix.relative(path.join('public', 'build'), localPath).split(path.sep).join('/')] = { size: buf.length, sha256: h };
    console.log(`ok (${(buf.length / 1048576).toFixed(2)} MB, sha256 ${h.slice(0, 12)}…)`);
  }

  /* atualiza manifest */
  const relBase = `build/${cityId}/`;
  const relJson = Object.keys(filesMap).find(k => k.endsWith('.json') && k.split('/').length === 2 && !k.includes('shared'));
  entry.status = 'present';
  entry.productVersion = buildJson.productVersion || entry.productVersion;
  entry.unity = buildJson.unityVersion || entry.unity;
  entry.baseUrl = relBase;
  entry.json = relJson ? relJson.split('/').slice(1).join('/') : (entry.json || path.basename(jsonRepoPath));
  entry.totalBytes = totalBytes;
  entry.downloadedAt = new Date().toISOString();
  entry.source = { repo, branch, ref: branch, method: 'tools/fetch-build.mjs (api.github.com blobs)', downloadedAt: entry.downloadedAt };
  /* arquivos locais: os do dir da cidade + referências shared já gravadas em disco */
  entry.files = {};
  for (const [k, v] of Object.entries(filesMap)) {
    if (k.startsWith('shared/')) continue; /* compartilhados: não poluir o entry da cidade */
    entry.files[k] = v;
  }
  if (!entry.sharedFiles) entry.sharedFiles = {};
  for (const [k, v] of Object.entries(filesMap)) {
    if (k.startsWith('shared/')) entry.sharedFiles[k] = v;
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`\nmanifest atualizado: ${cityId} -> present (${entry.json}, ${entry.unity}, ${entry.productVersion})`);
  console.log('próximos passos:');
  console.log('  node tools/precompress.mjs --dir public/build   (sidecars .br)');
  console.log('  node tools/hash-check.mjs                       (validação)');
  console.log(`  no site: ?city=${cityId} ou Configurações -> Cidade`);
}

main().catch(e => { console.error(e); process.exit(1); });