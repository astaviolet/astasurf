/* ============================================================================
 * astasurf — loader.js
 * Injeta o build Unity WebGL OFICIAL (intacto, em public/build/<cidade>/) em
 * tela cheia, com:
 *   - compatibilidade mobile destravada (o UnityLoader padrão mostra popup
 *     "not supported on mobiles" — nós sobrescrevemos compatibilityCheck);
 *   - resolução interna custom + upscale por CSS (DPR clamp, truque Ashuni);
 *   - captura da memória wasm (Module.wasmMemory / hook no construtor
 *     WebAssembly.Memory) para o modo No Coin;
 *   - hook onsuccess(Module) => controle total em runtime, sem editar binário.
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var loader = AS.loader = {
    module: null,        // Module real do Unity (via params.onsuccess)
    instance: null,      // instância retornada pelo UnityLoader.instantiate
    canvas: null,
    memory: null,        // WebAssembly.Memory do jogo (No Coin)
    manifest: null,
    city: null,
    state: 'idle',       // idle | loading | ready | error
    progress: 0,
    timings: {},         // linha do tempo de carregamento (exportável no HUD)
    _memHook: null,
    _guardTimer: null,
    _dprOverrideInstalled: false,
    _scriptLoaded: false
  };

  /* O UnityLoader chama parent.showUnitywebNoSupport() quando o fetch do json
   * falha (404). Definimos um handler honesto em vez de TypeError mudo. */
  window.showUnitywebNoSupport = function () {
    AS.hud.error('Arquivos do build não encontrados (404). Rode tools/fetch-build.mjs / confira public/build/.');
  };

  /* ------------------------------------------------------------------
   * Hook no construtor WebAssembly.Memory: captura a memória do jogo mesmo
   * se o Module não for exposto. O loader faz um probe pequeno
   * ({initial:1,maximum:1,shared:true}) — ignoramos memórias <= 64 páginas
   * (4 MB) e só capturamos a memória real (o jogo pede ~352 MB).
   * ------------------------------------------------------------------ */
  function installMemoryHook() {
    if (loader._dprOverrideInstalled === 'hook') return; // já instalado
    if (!window.WebAssembly || !window.WebAssembly.Memory) return;
    var Orig = window.WebAssembly.Memory;
    if (Orig.__astasurfHooked) { loader._memHook = Orig.__astasurfLast || loader._memHook; return; }
    function Hooked(desc) {
      var m = (new.target) ? new Orig(desc) : Orig(desc);
      try {
        if (desc && desc.initial > 64) {
          loader._memHook = m;
          Orig.__astasurfLast = m;
        }
      } catch (e) { /* ignore */ }
      return m;
    }
    Hooked.prototype = Orig.prototype;
    Hooked.__astasurfHooked = true;
    try { window.WebAssembly.Memory = Hooked; } catch (e) { /* proprietário? */ }
    loader._dprOverrideInstalled = 'hook';
  }

  /* ------------------------------------------------------------------
   * Override do devicePixelRatio ANTES do instantiate: o framework lê
   * window.devicePixelRatio em alguns caminhos e o jogo lê
   * Module.devicePixelRatio (JS_SystemInfo_GetPreferredDevicePixelRatio).
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------
   * Timer da fase pós-download: "100% — iniciando o jogo… 1min 23s".
   * Compilação do wasm (25MB) + init do Unity rodam SEM eventos de
   * progresso; em celular fraco levam de 1 a 10+ minutos. Sem este timer
   * o usuário vê "100%" parado e acha que travou (reproduzido em teste).
   * ------------------------------------------------------------------ */
  function startPhaseTimer() {
    var t0 = performance.now();
    loader._phaseTimer = setInterval(function () {
      if (loader.state !== 'loading') { clearInterval(loader._phaseTimer); loader._phaseTimer = 0; return; }
      var s = Math.round((performance.now() - t0) / 1000);
      var node = util.$('#splash-progress');
      if (node) {
        node.textContent = '100% — iniciando o jogo (compilando wasm + assets, é normal demorar)… ' +
          (s >= 60 ? Math.floor(s / 60) + 'min ' + (s % 60) + 's' : s + 's');
      }
    }, 1000);
  }

  /* ------------------------------------------------------------------
   * Bypass do wrapper do portal 4399.
   * O UnityLoader.2019.2.js deste espelho foi MODIFICADO pelo 4399: na linha
   * que instala a entrada real do framework (UnityLoader[<md5>] = UnityModule)
   * eles colocaram o SEU global my4399UnityModule — uma fábrica com o
   * framework remexido + 878KB de ads/telemetria do portal (fica em 4399.js,
   * que nós NÃO carregamos de propósito). Sem esse global: ReferenceError e
   * o jogo nunca inicializa (reproduzido em headless Chromium).
   * Solução 100% na nossa camada (nenhum byte do build é tocado):
   * definimos my4399UnityModule como um getter que devolve um wrapper
   * transparente chamando a fábrica REAL — o global UnityModule, definido
   * quando o blob do framework oficial é avaliado. O jogo roda sem o
   * código do 4399 (sem ads, sem conexões de terceiros).
   * ------------------------------------------------------------------ */
  function installMy4399Bypass() {
    if (loader._my4399Bypass) return;
    loader._my4399Bypass = true;
    try {
      Object.defineProperty(window, 'my4399UnityModule', {
        configurable: true,
        get: function () {
          return function (inst) {
            if (typeof window.UnityModule !== 'function') {
              throw new Error('bypass 4399: global UnityModule (framework real) não encontrado');
            }
            return window.UnityModule(inst);
          };
        },
        set: function () { /* no-op */ }
      });
    } catch (e) { console.warn('[4399 bypass] falha ao instalar:', e); }
  }

  function installDprOverride() {
    if (loader._dprOverrideInstalled === 'dpr') return;
    var native = util.nativeDpr || 1; /* cache do boot — nunca o getter */
    try {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        get: function () {
          /* guarda de reentrância: effectiveDpr (e qualquer leitura futura)
           * não pode re-entrar no getter => stack overflow. */
          if (loader._inDprGet) return util.nativeDpr || 1;
          loader._inDprGet = true;
          try {
            var cssW = loader.cssSize().w;
            return AS.profiles.effectiveDpr(cssW) || (util.nativeDpr || 1);
          } finally { loader._inDprGet = false; }
        },
        /* setter no-op: código em strict-mode que atribuir a window.devicePixelRatio
         * não pode estourar TypeError */
        set: function () { /* ignora de propósito */ }
      });
    } catch (e) { /* alguns navegadores não permitem; Module.devicePixelRatio ainda vale */ }
    loader._dprOverrideInstalled = 'dpr';
  }

  loader.cssSize = function () {
    var stage = util.$('#stage');
    if (!stage) return { w: 0, h: 0 };
    return { w: stage.clientWidth || window.innerWidth, h: stage.clientHeight || window.innerHeight };
  };

  loader.loadManifest = function () {
    if (loader.manifest) return Promise.resolve(loader.manifest);
    return fetch('build-manifest.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('build-manifest.json HTTP ' + r.status);
        return r.json();
      })
      .then(function (m) { loader.manifest = m; return m; });
  };

  loader.loadCity = function (cityId) {
    return loader.loadManifest().then(function (manifest) {
      var city = manifest.cities[cityId];
      if (!city) throw new Error('Cidade desconhecida no manifest: ' + cityId);
      if (city.status !== 'present') {
        throw new Error('Build "' + cityId + '" não baixado. Rode: node tools/fetch-build.mjs --city ' + cityId);
      }
      loader.city = cityId;
      loader.cityDef = city;
      loader.state = 'loading';
      loader.timings = { t0: performance.now(), city: cityId, unity: city.unity, productVersion: city.productVersion };
      AS.bus.emit('loader:loading', city);

      /* window.config é lido pelo UnityLoader para progresso (cachedDecompressedFileSizes) */
      window.config = {
        title: city.label + ' — Subway Surfers (astasurf)',
        unityVersion: city.unity,
        unityWebglBuildUrl: city.baseUrl + city.json,
        fileSize: Math.round((city.totalBytes || 0) / (1024 * 1024)),
        cachedDecompressedFileSizes: city.cachedDecompressedFileSizes || {}
      };

      installMemoryHook();
      installDprOverride();

      var base = city.baseUrl; /* ex.: build/sanfrancisco/ */
      var jsonUrl = base + city.json; /* contém /Build/ => progresso do loader funciona */

      /* ---- heap menor em aparelhos fracos (anti-OOM) ----
       * O build pede 352MB de uma vez (TOTAL_MEMORY no json). Em celular com
       * pouca RAM o Chrome responde "RangeError: WebAssembly.Memory(): could
       * not allocate memory". O framework LÊ Module["TOTAL_MEMORY"] e o
       * UnityLoader só preenche chaves AUSENTES do json => definir aqui tem
       * prioridade, sem tocar em binário. É seguro reduzir: o heap cresce sob
       * demanda (wasmMemory.grow/enlargeMemory no framework). O degrau é
       * gravado pelo handler de OOM (main.js) em localStorage; ?mem=N força
       * um valor pontual (teste/diagnóstico). */
      var memLimit = util.storage.get('astasurf.memLimit.v1', 0) | 0;
      var qmem = parseInt(util.query().mem, 10);
      if (qmem > 0) memLimit = qmem;
      if (memLimit > 0) console.info('[astasurf] heap reduzido p/ ' + Math.round(memLimit / 1048576) + 'MB');

      return util.loadScript(base + 'UnityLoader.2019.2.js').then(function () {
        loader._scriptLoaded = true;
        installMy4399Bypass();
        return new Promise(function (resolve, reject) {
          var params = {
            /* Destrava mobile: o compatibilityCheck padrão bloqueia com popup. */
            compatibilityCheck: function (_p, ok) { ok(); },
            /* Erros viram toast no HUD em vez de dialog bloqueante. */
            popup: function (msg) {
              console.error('[unity popup]', msg);
              AS.hud.error(typeof msg === 'string' ? msg : 'Erro do Unity (ver console)');
            },
            onerror: function (err) {
              loader.state = 'error';
              console.error('[unity onerror]', err);
              reject(new Error(typeof err === 'string' ? err : 'Erro de carregamento (ver console)'));
            },
            onProgress: function (_inst, fraction) {
              loader.progress = fraction;
              loader.timings.tProgress50 = loader.timings.tProgress50 || (fraction >= 0.5 ? performance.now() : undefined);
              loader._lastProgressAt = performance.now(); /* watchdog sensato */
              AS.hud.setProgress(fraction);
              /* 100% baixado => fase silenciosa (compilar wasm + init Unity)
               * que em celular fraco leva MINUTOS: mostra tempo decorrido
               * para o usuário saber que está vivo, e não "travado". */
              if (fraction >= 1 && !loader._phaseTimer) startPhaseTimer();
            },
            /* O loader chama onsuccess(Module) no postRun => Module REAL. */
            onsuccess: function (mod) { loader.onModule(mod); resolve(mod); },
            Module: {
              /* Overrides de config em runtime (o json do build só preenche
               * chaves AUSENTES — o que definimos aqui tem prioridade). */
              devicePixelRatio: AS.profiles.effectiveDpr(loader.cssSize().w),
              webglContextAttributes: {
                preserveDrawingBuffer: false,
                antialias: !!AS.profiles.profileDef().antialias,
                powerPreference: AS.profiles.profileDef().powerPreference || 'high-performance',
                desynchronized: !!AS.profiles.profileDef().desynchronized
              },
              onRuntimeInitialized: function () {
                loader.timings.tRuntimeInitialized = performance.now();
              }
            }
          };
          /* heap reduzido (aparelhos fracos): só quando há degrau ativo */
          if (memLimit > 0) params.Module.TOTAL_MEMORY = memLimit;
          try {
            loader.instance = window.UnityLoader.instantiate('game', jsonUrl, params);
            /* o bridge limpo (initPokiBridge) usa esse global p/ SendMessage —
             * é o mesmo nome que o host original expõe */
            window.unityGame = loader.instance;
          } catch (e) { reject(e); }
          /* Watchdog SENSATO por fase:
           * - download: desiste se o progresso congelar por 90s;
           * - pós-100% (compilar wasm + init Unity, sem eventos de progresso):
           *   janela de 10min parado / 25min total — em celular fraco essa
           *   fase leva MINUTOS e NÃO é travamento (reproduzido em teste). */
          loader._lastProgressAt = performance.now();
          var t0Watch = performance.now();
          var wd = setInterval(function () {
            if (loader.state !== 'loading') { clearInterval(wd); return; }
            var now = performance.now();
            var stalled = now - (loader._lastProgressAt || t0Watch);
            var done = (loader.progress || 0) >= 0.999;
            var stallLimit = done ? 600000 : 90000;
            var capLimit = done ? 1500000 : 900000;
            if (stalled > stallLimit || now - t0Watch > capLimit) {
              clearInterval(wd);
              loader.state = 'error';
              reject(new Error(stalled > stallLimit
                ? (done
                  ? 'Iniciação do jogo parada há 10min depois do download — pode ser memória insuficiente do aparelho (o jogo reserva 352MB de heap). Tente de novo / feche outras abas.'
                  : 'Carregamento travou há 90s (progresso parado) — confira a rede ou tente de novo.')
                : 'Carregamento passou de 25min — tente de novo (o cache ajuda na 2ª vez).'));
            }
          }, 15000);
        });
      });
    });
  };

  loader.onModule = function (mod) {
    loader.module = mod;
    loader.canvas = mod.canvas || util.$('#stage canvas');
    loader.timings.tModuleReady = performance.now();

    /* Memória wasm: oficial via Module.wasmMemory; backup via hook. */
    loader.memory = mod.wasmMemory || loader._memHook || null;

    /* Canvas: CSS 100% (upscale), sem borda, touch-action none via CSS. */
    if (loader.canvas) {
      loader.canvas.style.width = '100%';
      loader.canvas.style.height = '100%';
      loader.canvas.style.display = 'block';
      loader.canvas.setAttribute('tabindex', '0');
    }

    /* Resolução inicial + guarda (Unity pode re-dimensionar em resize/fullscreen) */
    loader.applyResolution(true);
    if (loader._guardTimer) clearInterval(loader._guardTimer);
    loader._guardTimer = setInterval(function () { loader.applyResolution(false); }, 400);
    window.addEventListener('resize', function () {
      setTimeout(function () { loader.applyResolution(false); }, 60);
      setTimeout(function () { loader.applyResolution(false); }, 400);
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { loader.applyResolution(true); }, 250);
    });

    AS.profiles.applyVisuals();
    AS.bus.emit('module:ready', { module: mod, memory: loader.memory });
    loader.state = 'ready';
    AS.hud.ready();
  };

  /* Aplica a resolução interna alvo. Em 'custom' crava via setCanvasSize;
   * em 'auto' o DPR override já faz o trabalho (o guarda aqui é rede de
   * segurança contra recalques do próprio Unity). */
  loader.applyResolution = function (force) {
    var mod = loader.module;
    if (!mod || typeof mod.setCanvasSize !== 'function') return;
    var css = loader.cssSize();
    if (css.w <= 0 || css.h <= 0) return;
    var target = AS.profiles.targetInternal(css.w, css.h);
    var w = target[0], h = target[1];
    if (!w || !h) return;
    var cv = loader.canvas;
    var curW = cv ? cv.width : 0, curH = cv ? cv.height : 0;
    if (!force && Math.abs(curW - w) <= 2 && Math.abs(curH - h) <= 2) return;
    try {
      mod.setCanvasSize(w, h, false);
      loader.timings.lastInternal = w + 'x' + h;
    } catch (e) { /* runtime ainda não pronto */ }
    if (cv) { cv.style.width = '100%'; cv.style.height = '100%'; }
    AS.profiles.applyVisuals();
  };

  /* Mudou o perfil em runtime (dpr/resolução) — sem reload. */
  loader.applyProfileRuntime = function () {
    if (loader.module) {
      try {
        loader.module.devicePixelRatio = AS.profiles.effectiveDpr(loader.cssSize().w);
      } catch (e) { /* ignore */ }
      loader.applyResolution(true);
    }
    AS.profiles.applyVisuals();
  };

  /* Restart: tenta tap sintético na zona de "jogar de novo" do game-over;
   * se a run não reiniciar em 2.5s, reload seco (cache SW/UnityCache deixa
   * o reload rápido). */
  loader.restart = function () {
    var cv = loader.canvas;
    if (!cv) { location.reload(); return; }
    var r = cv.getBoundingClientRect();
    var x = r.left + r.width * 0.5;
    var y = r.top + r.height * 0.72; /* zona típica do botão de retry */
    AS.input.dispatchTap(cv, x, y);
    var restarted = false;
    var offStart = AS.bus.on('run:start', function () { restarted = true; });
    setTimeout(function () {
      offStart();
      if (!restarted && !AS.run.running) location.reload();
    }, 2500);
  };

  loader.setCity = function (cityId) {
    var q = util.query();
    q.city = cityId;
    var params = Object.keys(q).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); }).join('&');
    location.search = '?' + params;
  };

  loader.reload = function () { location.reload(); };
})();