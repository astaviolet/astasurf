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

    /* Service worker (brotli sidecars + cache do build) */
    var swWanted = AS.profiles.config.swBrotli != null ? AS.profiles.config.swBrotli : AS.profiles.profileDef().swBrotli;
    if (swWanted && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js', { scope: './' }).then(function () {
        /* ok */
      }).catch(function (e) {
        console.warn('[sw] registro falhou (jogo segue normal, sem compressão):', e);
      });
    }

    /* Splash */
    var splash = util.$('#splash');
    var playBtn = util.$('#btn-play');
    var splashInfo = util.$('#splash-info');
    var chipsWrap = util.$('#splash-profiles');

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

    /* chips de perfil no splash */
    if (chipsWrap) {
      AS.profiles.order.forEach(function (k) {
        var b = document.createElement('button');
        b.className = 'chip' + (AS.profiles.config.profile === k ? ' on' : '');
        b.textContent = AS.profiles.list[k].label;
        b.addEventListener('click', function () {
          AS.profiles.set('profile', k);
          util.$$('.chip', chipsWrap).forEach(function (x) { x.classList.toggle('on', x === b); });
          if (AS.loader.state === 'ready') AS.loader.applyProfileRuntime();
        });
        chipsWrap.appendChild(b);
      });
    }

    if (playBtn) {
      playBtn.addEventListener('click', function () {
        playBtn.disabled = true;
        playBtn.textContent = 'Carregando…';
        AS.loader.loadCity(AS.profiles.config.city).catch(function (err) {
          console.error(err);
          playBtn.disabled = false;
          playBtn.textContent = 'JOGAR';
          util.toast(err.message || String(err), 8000);
          var info = util.$('#splash-error');
          if (info) info.textContent = String(err.message || err);
        });
      });
    }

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