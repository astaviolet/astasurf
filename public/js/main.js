/* ============================================================================
 * astasurf — main.js
 * Boot: carrega config (perfil mobile => ultra_leve), prepara HUD/input/
 * settings, registra o service worker (brotli + cache) e espera o toque no
 * JOGAR para iniciar o build oficial (gesto do usuário também libera áudio).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  function boot() {
    AS.profiles.load();

    /* overrides por query string: ?city=x&profile=y&nocoin=1 */
    var q = util.query();
    if (q.city) AS.profiles.config.city = q.city;
    if (q.profile && AS.profiles.list[q.profile]) AS.profiles.config.profile = q.profile;
    if (q.nocoin === '1') AS.profiles.config.nocoin = true;
    if (q.profile === 'ultra_leve' || q.nocoin === '1') AS.profiles.save();

    AS.hud.init();
    AS.input.init();
    AS.settings.init ? AS.settings.init() : null;

    /* No Coin: anexa assim que o Module real chegar */
    AS.bus.on('module:ready', function (e) { AS.nocoin.attach(e.module); });

    /* Service worker (brotli sidecars + cache do build).
     * IMPORTANTE: o jogo só começa DEPOIS que o SW assume o controle —
     * assim até a 1ª descarga dos bundles passa pelo sidecar .br
     * (~22MB em vez de ~54MB no GitHub Pages, que não negocia brotli).
     * Sem SW / 8s de timeout => começa normal (nunca bloqueia o jogo). */
    var swReady = (function () {
      var swWanted = AS.profiles.config.swBrotli != null ? AS.profiles.config.swBrotli : AS.profiles.profileDef().swBrotli;
      if (!swWanted || !('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return Promise.resolve(false);
      if (navigator.serviceWorker.controller) return Promise.resolve(true);
      return navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).then(function (reg) {
        try { if (reg && reg.update) reg.update(); } catch (e) { /* ignore */ }
        return new Promise(function (resolve) {
          var done = false;
          var fin = function (v) { if (!done) { done = true; resolve(v); } };
          setTimeout(function () { fin(!!navigator.serviceWorker.controller); }, 8000);
          navigator.serviceWorker.ready.then(function () {
            if (navigator.serviceWorker.controller) return fin(true);
            var onChanged = function () {
              navigator.serviceWorker.removeEventListener('controllerchange', onChanged);
              fin(!!navigator.serviceWorker.controller);
            };
            navigator.serviceWorker.addEventListener('controllerchange', onChanged);
          }).catch(function () { fin(false); });
        });
      }).catch(function (e) {
        console.warn('[sw] registro falhou (jogo segue normal, sem compressão):', e);
        return false;
      });
    })();

    /* Splash (agora é só tela de progresso — o jogo inicia sozinho) */
    var splash = util.$('#splash');
    var splashInfo = util.$('#splash-info');

    AS.loader.loadManifest().then(function (man) {
      var c = man.cities[AS.profiles.config.city] || man.cities[man.defaultCity] || {};
      if (splashInfo) {
        splashInfo.innerHTML =
          '<b>' + (c.label || AS.profiles.config.city) + '</b> · Subway Surfers ' + (c.productVersion || '?') +
          ' · Unity ' + (c.unity || '?') + ' · build web oficial (Kiloo), arquivos intactos';
      }
      if (!c || c.status !== 'present') {
        AS.profiles.config.city = man.defaultCity;
        if (splashInfo) splashInfo.textContent = 'Build padrão: ' + man.defaultCity;
      }
    }).catch(function () { /* manifest opcional no splash */ });

    /* Início automático do build oficial — sem tela de "JOGAR".
     * (O gesto do usuário era só um unlock de áudio; o emscripten/Unity
     * destrava o AudioContext no primeiro toque durante o gameplay.) */
    function startGame() {
      var errBox = util.$('#splash-error');
      if (errBox) errBox.textContent = '';
      if (splash) splash.classList.remove('gone');
      AS.loader.loadCity(AS.profiles.config.city).catch(function (err) {
        console.error(err);
        util.reportError({
          msg: 'falha ao carregar o jogo: ' + ((err && err.message) || err),
          name: (err && err.name) || 'Error',
          stack: (err && err.stack) || ''
        });
        util.toast((err && err.message) || String(err), 8000);
        if (errBox) {
          errBox.textContent = '';
          var m = document.createElement('div');
          m.textContent = String((err && err.message) || err);
          var b = document.createElement('button');
          b.textContent = 'Tentar de novo';
          b.style.cssText = 'margin-top:10px;padding:10px 22px;border:0;border-radius:10px;background:#ffd23e;color:#111;font-weight:700;font-size:15px';
          b.addEventListener('click', startGame);
          errBox.appendChild(m);
          errBox.appendChild(b);
        }
      });
    }
    swReady.then(function () { startGame(); });

    /* esconde splash quando o módulo fica pronto */
    AS.bus.on('module:ready', function () {
      if (splash) setTimeout(function () { splash.classList.add('gone'); }, 250);
    });

    /* erros globais => diagnóstico com stack completa (overlay + export) */
    window.addEventListener('error', function (e) {
      var err = e.error || {};
      util.reportError({
        msg: e.message || 'erro', name: err.name || 'Error', stack: err.stack,
        file: e.filename, line: e.lineno, col: e.colno
      });
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e.reason;
      util.reportError({
        msg: (r && r.message) || String(r),
        name: (r && r.name) || 'UnhandledRejection',
        stack: (r && r.stack) || ''
      });
    });

    /* esconder/mostrar teclas na tela conforme config */
    function applyKeysVisibility() {
      var keys = util.$('#keys');
      if (keys) keys.style.display = AS.profiles.showKeysEffective() ? '' : 'none';
    }
    applyKeysVisibility();
    AS.bus.on('config:changed', applyKeysVisibility);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();