/* ============================================================================
 * astasurf — sw.js
 * Service worker da camada de mod:
 *  1. Cache-first dos arquivos do build (second load instantâneo no celular);
 *  2. Sidecars Brotli (.br): baixa a versão comprimida (~4x menor no wasm),
 *     decomprime no aparelho (DecompressionStream) e entrega os bytes originais
 *     pro UnityLoader — o binário em disco nunca é alterado;
 *  3. Precache do shell (html/css/js/manifest).
 * Falhou qualquer coisa => rede normal. O jogo funciona sem este SW.
 * ==========================================================================*/
'use strict';

/* ATENÇÃO: ao publicar mudança de shell, subir este número E o ?v= do
 * index.html (js/css) juntos — o index.html usa ?v=N para furar o cache
 * HTTP do GitHub Pages (max-age=600) e o controllerchange recarrega a página. */
var VERSION = 'astasurf-v9';
var SHELL_CACHE = VERSION + '-shell';
var BUILD_CACHE = VERSION + '-build';

var SHELL_FILES = [
  './',
  './index.html',
  './css/app.css',
  './build-manifest.json',
  './js/util.js',
  './js/profiles.js',
  './js/bridge.js',
  './js/loader.js',
  './js/input.js',
  './js/hud.js',
  './js/nocoin.js',
  './js/calibrate.js',
  './js/settings.js',
  './js/main.js'
];

self.addEventListener('install', function (e) {
  /* Nunca bloquear a instalação: shell vem da rede com timeout de 4 s por
   * arquivo (página funciona sem rede); falhas não abortam o install. */
  function precache(u) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var to = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4000);
    return fetch(u, { cache: 'reload', signal: ctrl ? ctrl.signal : undefined })
      .then(function (resp) {
        clearTimeout(to);
        if (!resp || !resp.ok) return null;
        return caches.open(SHELL_CACHE).then(function (cache) { return cache.put(u, resp.clone()); });
      })
      .catch(function () { clearTimeout(to); /* segue sem ele */ });
  }
  e.waitUntil(
    Promise.all(SHELL_FILES.map(precache)).then(function () { return self.skipWaiting(); })
      .catch(function () { return self.skipWaiting(); })
  );
  /* fallback de segurança: nunca deixar o install pendurado para sempre */
  setTimeout(function () { try { self.skipWaiting(); } catch (e) {} }, 3000);
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== SHELL_CACHE && k !== BUILD_CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
      .then(function () {
        /* avisa as páginas abertas: "sou novos, recarreguem com ?v=N" */
        return self.clients.matchAll({ type: 'window' }).then(function (cs) {
          cs.forEach(function (c) {
            try { c.postMessage({ type: 'astasurf-sw-updated', version: VERSION }); } catch (err) { /* ignore */ }
          });
        });
      })
  );
});

self.addEventListener('message', function (e) {
  if (e.data === 'clear-cache') {
    e.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
    );
  }
});

function isBuildFile(url) {
  return /\.unityweb(\?.*)?$/.test(url.pathname) || /\.wasm(\?.*)?$/.test(url.pathname) || /\/Build\//.test(url.pathname);
}

/* ---- Patch em tempo de entrega (SÓ o JS do framework) ----
 * O framework oficial expõe _JS_Eval_OpenURL: `location.href=<url vinda do C#
 * do jogo>` — em certos fluxos o jogo usa isso para navegar PARA FORA do nosso
 * site (reproduzido no celular do usuário). O arquivo original no repo NÃO é
 * tocado (hash-check continua passando, byte a byte); o patch existe apenas na
 * resposta HTTP que este SW entrega, e toda URL bloqueada vai pro console.
 * Segunda camada: Navigation API no index.html. Documentado em docs/versao.md. */
var FRAMEWORK_PATCH_FROM = 'function _JS_Eval_OpenURL(ptr){var str=Pointer_stringify(ptr);location.href=str}';
var FRAMEWORK_PATCH_TO = 'function _JS_Eval_OpenURL(ptr){var str=Pointer_stringify(ptr);console.warn("[astasurf] OpenURL bloqueado:",str)}';

function isFramework(url) { return /wasm\.framework\.unityweb(\?.*)?$/i.test(url.pathname); }

function patchFrameworkBytes(buf) {
  try {
    var text = new TextDecoder('utf-8').decode(buf);
    if (text.indexOf(FRAMEWORK_PATCH_FROM) < 0) return new Uint8Array(buf); /* já patchado/outra versão */
    var out = text.split(FRAMEWORK_PATCH_FROM).join(FRAMEWORK_PATCH_TO);
    return new TextEncoder().encode(out);
  } catch (e) { return new Uint8Array(buf); }
}

/* Baixa o sidecar .br e devolve os bytes originais decomprimidos. */
function tryBrotli(request, url) {
  if (typeof DecompressionStream !== 'function') return Promise.resolve(null);
  var brUrl = new Request(url.href + '.br', { cache: 'force-cache' });
  return fetch(brUrl).then(function (brResp) {
    if (!brResp || !brResp.ok) return null;
    return brResp.arrayBuffer().then(function (brBuf) {
        var ds = new DecompressionStream('br');
        var stream = new Blob([brBuf]).stream().pipeThrough(ds);
        return new Response(stream).arrayBuffer().then(function (decoded) {
          if (isFramework(url)) decoded = patchFrameworkBytes(decoded); /* OpenURL neutralizado em entrega */
          return new Response(decoded, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(decoded.byteLength),
            'X-astasurf-encoding': 'br'
          }
        });
      });
    });
  }).catch(function () { return null; });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* ---- build files: cache-first, senão rede (+brotli sidecar) ---- */
  if (isBuildFile(url)) {
    e.respondWith(
      caches.open(BUILD_CACHE).then(function (cache) {
        return cache.match(req, { ignoreSearch: false }).then(function (hit) {
          if (hit) return hit;
          return tryBrotli(req, url).then(function (brResp) {
            if (brResp) {
              var copy = brResp.clone();
              cache.put(req, copy).catch(function () { /* quota */ });
              return brResp;
            }
            return fetch(req).then(function (resp) {
              /* framework: patch em entrega mesmo no fallback sem brotli */
              if (isFramework(url) && resp && resp.ok) {
                return resp.arrayBuffer().then(function (buf) {
                  var patched = patchFrameworkBytes(buf);
                  return new Response(patched, {
                    status: 200,
                    headers: {
                      'Content-Type': 'application/octet-stream',
                      'Content-Length': String(patched.byteLength),
                      'X-astasurf-encoding': 'patched'
                    }
                  });
                });
              }
              /* nunca cachear página de erro/HTML como se fosse o binário */
              var ct = (resp && resp.headers && resp.headers.get('Content-Type')) || '';
              if (resp && resp.ok && !/text\/html/i.test(ct)) cache.put(req, resp.clone()).catch(function () { /* quota */ });
              return resp;
            });
          });
        });
      }).catch(function () { return fetch(req); })
    );
    return;
  }

  /* ---- demais same-origin: network-first c/ fallback de cache ---- */
  e.respondWith(
    fetch(req).then(function (resp) {
      if (resp && resp.ok && /\.js$|\.css$|\.json$/.test(url.pathname)) {
        var c = resp.clone();
        caches.open(SHELL_CACHE).then(function (cache) { cache.put(req, c).catch(function () {}); }).catch(function () {});
      }
      return resp;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || Response.error(); });
    })
  );
});