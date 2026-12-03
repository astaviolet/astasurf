/* ============================================================================
 * astasurf — hud.js
 * Cronômetro em ms (inicia no início da run via bridge Poki, para na batida),
 * contador de FPS + frame-time, luzes das teclas, progresso de carregamento,
 * restart e exportação de medições (docs/medicoes.md).
 *
 * Anti-travamento: um único rAF loop; texto com tabular-nums e contain;
 * barra de progresso por transform (sem reflow); sem sombra/blur quando o
 * perfil está sem efeitos (ultra_leve).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var hud = AS.hud = {
    visible: true,
    stats: {
      device: null,
      load: {},
      fps: { samples: [], worst: 0 },
      runs: []
    }
  };

  var el = {};
  var rafId = 0;
  var lastTs = 0, emaDt = 16.7, worstWindow = [];
  var lastFpsText = 0, lastTimerText = 0;

  function collectDevice() {
    var nav = navigator;
    hud.stats.device = {
      ua: nav.userAgent,
      dpr: window.devicePixelRatio || 1,
      cores: nav.hardwareConcurrency || null,
      mobile: util.isMobile(),
      memoryMB: nav.deviceMemory || null,
      jsHeapMB: (performance && performance.memory) ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      screen: screen.width + 'x' + screen.height,
      lang: nav.language
    };
  }

  hud.init = function () {
    collectDevice();
    el.timer = util.$('#timer-val');
    el.runstate = util.$('#run-state');
    el.fps = util.$('#fps-val');
    el.frametime = util.$('#ft-val');
    el.progressWrap = util.$('#hud-progress');
    el.progressBar = util.$('#progress-bar');
    el.progressText = util.$('#progress-text');
    el.splashProgress = util.$('#splash-progress');
    el.hudRoot = util.$('#hud');
    el.app = util.$('#app');

    /* lifecycle da run (eventos do bridge clean-room) */
    AS.bus.on('run:start', function (info) {
      if (el.runstate) { el.runstate.textContent = 'RUN'; el.runstate.className = 'run'; }
      AS.hud.stats.load.firstRunAt = performance.now();
      AS.bus.emit('hud:runstate', info);
    });
    AS.bus.on('run:stop', function (info) {
      if (el.runstate) {
        el.runstate.textContent = info && info.reason === 'coin' ? 'COIN!' : 'FIM';
        el.runstate.className = 'end';
      }
      if (info && info.durationMs != null) {
        hud.stats.runs.push({ at: Date.now(), ms: Math.round(info.durationMs), reason: info.reason });
        if (hud.stats.runs.length > 100) hud.stats.runs.shift();
      }
      AS.bus.emit('hud:runstate', info);
    });
    AS.bus.on('input:key', function (info) {
      var node = util.$('#keys [data-key="' + info.key + '"]');
      if (node) node.classList.toggle('lit', !!info.down);
    });
    AS.bus.on('nocoin:trigger', function (info) {
      if (el.runstate) { el.runstate.textContent = 'NO COIN'; el.runstate.className = 'end'; }
    });

    /* botões do HUD */
    var bRestart = util.$('#btn-restart'); if (bRestart) bRestart.addEventListener('click', function () { AS.loader.restart(); });
    var bSettings = util.$('#btn-settings'); if (bSettings) bSettings.addEventListener('click', function () { AS.settings.toggle(); });
    var bHud = util.$('#btn-hud'); if (bHud) bHud.addEventListener('click', function () { hud.toggle(); });
    var bFull = util.$('#btn-fullscreen');
    if (bFull) bFull.addEventListener('click', function () {
      try {
        if (!document.fullscreenElement) {
          (document.getElementById('app') || document.documentElement).requestFullscreen();
        } else document.exitFullscreen();
      } catch (e) { util.toast('Fullscreen indisponível'); }
    });

    rafId = requestAnimationFrame(loop);
  };

  function loop(ts) {
    rafId = requestAnimationFrame(loop);
    if (!lastTs) { lastTs = ts; return; }
    var dt = ts - lastTs;
    lastTs = ts;
    if (dt <= 0 || dt > 2000) return; /* ignore pausas de aba */

    /* FPS + frame-time (EMA) */
    emaDt = emaDt * 0.9 + dt * 0.1;
    worstWindow.push(dt);
    if (worstWindow.length > 240) worstWindow.shift(); /* ~4s a 60fps */

    var prof = AS.profiles.profileDef();
    var now = performance.now();

    /* cronômetro da run — taxa do perfil (ultra_leve: 20Hz) */
    if (AS.run.running && el.timer && (now - lastTimerText) >= (1000 / (prof.hudRate || 30))) {
      lastTimerText = now;
      el.timer.textContent = util.fmtMs(now - AS.run.startedAt);
    }

    /* fps text a 4Hz (barato) */
    if (now - lastFpsText >= 250) {
      lastFpsText = now;
      var fps = 1000 / emaDt;
      if (el.fps) el.fps.textContent = String(Math.round(fps));
      if (el.frametime) el.frametime.textContent = emaDt.toFixed(1);
      var worst = 0;
      for (var i = 0; i < worstWindow.length; i++) if (worstWindow[i] > worst) worst = worstWindow[i];
      hud.stats.fps.worst = Math.max(hud.stats.fps.worst, worst);
      if ((worstWindow.length & 63) === 0) {
        hud.stats.fps.samples.push({ t: Math.round(now), fps: Math.round(fps), ft: +emaDt.toFixed(2), worst: +worst.toFixed(1) });
        if (hud.stats.fps.samples.length > 600) hud.stats.fps.samples.shift();
      }
    }
  }

  hud.setProgress = function (fraction) {
    var pct = util.clamp(fraction || 0, 0, 1);
    /* progresso visível NO splash (o #hud fica atrás dele durante o load) */
    if (el.splashProgress) {
      el.splashProgress.textContent = 'baixando build oficial… ' + Math.round(pct * 100) + '%';
    }
    if (!el.progressWrap) return;
    if (el.progressBar) el.progressBar.style.transform = 'scaleX(' + pct + ')';
    if (el.progressText) el.progressText.textContent = Math.round(pct * 100) + '%';
    if (pct >= 1 && el.progressWrap.parentNode) {
      /* esconde com fade via classe (sem layout) */
      setTimeout(function () { el.progressWrap.classList.add('done'); }, 350);
    }
  };

  hud.ready = function () {
    var t = AS.loader.timings || {};
    hud.stats.load = {
      city: t.city, unity: t.unity, productVersion: (AS.loader.cityDef || {}).productVersion,
      t0: t.t0 || null,
      tRuntimeInitialized: t.tRuntimeInitialized || null,
      tModuleReady: t.tModuleReady || null,
      loadMs: (t.tModuleReady && t.t0) ? Math.round(t.tModuleReady - t.t0) : null,
      initMs: (t.tRuntimeInitialized && t.t0) ? Math.round(t.tRuntimeInitialized - t.t0) : null,
      internal: t.lastInternal || null
    };
    util.toast('Jogo pronto' + (hud.stats.load.loadMs ? ' em ' + (hud.stats.load.loadMs / 1000).toFixed(1) + 's' : ''), 2200);
    AS.bus.emit('hud:ready', hud.stats.load);
  };

  hud.error = function (msg) {
    util.toast('Erro: ' + msg, 8000);
    if (el.runstate) { el.runstate.textContent = 'ERRO'; el.runstate.className = 'err'; }
  };

  hud.toggle = function () {
    hud.visible = !hud.visible;
    if (el.hudRoot) el.hudRoot.classList.toggle('hidden', !hud.visible);
    AS.profiles.set('hud', hud.visible);
  };

  hud.exportStats = function () {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      config: AS.profiles.config,
      device: hud.stats.device,
      load: hud.stats.load,
      nocoin: AS.nocoin ? AS.nocoin.status() : null,
      fps: hud.stats.fps,
      runs: hud.stats.runs,
      errors: util.errors
    }, null, 2);
  };
})();