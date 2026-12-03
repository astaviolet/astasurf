/* ============================================================================
 * astasurf — profiles.js
 * Perfis de performance (ultra_leve / balanceado / bonito), resolução interna,
 * stretch, saturação e persistência em localStorage + exportação de config.
 *
 * Tudo aqui é camada NOSSA: nenhum arquivo do build é tocado. Os ajustes são
 * aplicados em runtime via parâmetros do UnityLoader (Module.devicePixelRatio,
 * Module.webglContextAttributes, Module.setCanvasSize) e CSS no canvas.
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var STORE_KEY = 'astasurf.config.v1';

  /* ------------------------------------------------------------------
   * Perfis. dpr = multiplicador de resolução interna sobre o tamanho CSS.
   * Em celular fraco, 0.6–0.75 corta ~45–64% dos pixels renderizados.
   * ------------------------------------------------------------------ */
  var PROFILES = {
    ultra_leve: {
      label: 'Ultra Leve',
      desc: 'Padrão em celular fraco. DPR 0.6, sem antialias, HUD sem efeitos.',
      dpr: 0.6,
      dprCap: 0.75,          // teto se o usuário pedir "auto"
      antialias: false,
      desynchronized: true,  // reduz latência de apresentação (pode rasgar levemente)
      powerPreference: 'high-performance',
      hudRate: 20,           // Hz de atualização do texto do cronômetro
      hudEffects: false,     // zero box-shadow/blur no HUD
      swBrotli: true,        // usa service worker com sidecars .br
      keys: true
    },
    balanceado: {
      label: 'Balanceado',
      desc: 'DPR 1.0 (resolução CSS 1:1), HUD com efeitos leves.',
      dpr: 1.0,
      dprCap: 1.25,
      antialias: false,
      desynchronized: true,
      powerPreference: 'high-performance',
      hudRate: 30,
      hudEffects: true,
      swBrotli: true,
      keys: true
    },
    bonito: {
      label: 'Bonito',
      desc: 'DPR nativo (teto 2.0), antialias ligado, HUD completo.',
      dpr: null,             // null = seguir o devicePixelRatio nativo
      dprCap: 2.0,
      antialias: true,
      desynchronized: false,
      powerPreference: 'high-performance',
      hudRate: 60,
      hudEffects: true,
      swBrotli: true,
      keys: true
    }
  };

  var DEFAULTS = {
    profile: null,            // null = autodecidir (mobile => ultra_leve)
    city: 'sanfrancisco',
    resMode: 'auto',          // 'auto' (dpr) | 'custom' (largura interna fixa)
    customWidth: 608,         // usado quando resMode === 'custom'
    stretch: 0,               // 0–100 => scaleX 1.00–1.25 no wrapper do canvas
    saturation: 100,          // 0–200 => filter: saturate() no canvas
    fpsUnlock: true,          // sem teto artificial nosso; engine segue o vsync
    nocoin: false,
    nocoinAction: 'freeze',   // 'freeze' (zera moeda) | 'endrun' (exige calibração)
    swipeThreshold: 24,       // px — disparo no primeiro movimento que cruzar
    showKeys: null,           // null = auto (mobile sim, desktop não)
    hud: true,
    swBrotli: null,           // null = seguir o perfil
    calibRegionMB: 96         // região de memória usada na calibração do No Coin
  };

  var profiles = AS.profiles = {
    list: PROFILES,
    order: ['ultra_leve', 'balanceado', 'bonito'],
    config: null,

    /* ---------------------------- config ---------------------------- */
    load: function () {
      var saved = util.storage.get(STORE_KEY, {}) || {};
      var cfg = {};
      for (var k in DEFAULTS) cfg[k] = (k in saved) ? saved[k] : DEFAULTS[k];
      /* merge defensivo de campos extras salvos (nocoin.coinAddr etc.) */
      if (saved._extra) for (var e in saved._extra) cfg._extra = cfg._extra || {}, cfg._extra[e] = saved._extra[e];
      if (!cfg.profile || !PROFILES[cfg.profile]) {
        cfg.profile = 'ultra_leve'; /* padrão em qualquer aparelho (pedido do dono) */
      }
      this.config = cfg;
      this.applyBodyClasses();
      return cfg;
    },

    save: function () {
      var out = {};
      for (var k in this.config) if (k !== '_extra') out[k] = this.config[k];
      if (this.config._extra) out._extra = this.config._extra;
      util.storage.set(STORE_KEY, out);
    },

    set: function (key, value) {
      this.config[key] = value;
      this.save();
      this.applyBodyClasses();
      AS.bus.emit('config:changed', { key: key, value: value });
    },

    get extra() {
      if (!this.config._extra) this.config._extra = {};
      return this.config._extra;
    },

    profileDef: function () { return PROFILES[this.config.profile] || PROFILES.balanceado; },

    applyBodyClasses: function () {
      var b = document.body;
      if (!b) return;
      b.classList.toggle('hud-effects', !!this.profileDef().hudEffects);
      b.classList.toggle('is-mobile', util.isMobile());
    },

    /* ------------------------- export/import ------------------------ */
    exportJSON: function () {
      return JSON.stringify({ _astasurf: 'config-v1', at: new Date().toISOString(), config: this.config }, null, 2);
    },
    importJSON: function (text) {
      var obj = JSON.parse(text);
      var cfg = (obj && obj.config) ? obj.config : obj;
      if (!cfg || typeof cfg !== 'object') throw new Error('JSON de config inválido');
      for (var k in DEFAULTS) if (k in cfg) this.config[k] = cfg[k];
      if (cfg._extra) this.config._extra = cfg._extra;
      if (this.config.profile && !PROFILES[this.config.profile]) this.config.profile = 'balanceado';
      this.save();
      this.applyBodyClasses();
    },

    /* ---------------------- resolução interna ----------------------- */
    /* DPR efetivo dado o tamanho CSS atual (w em px). */
    effectiveDpr: function (cssW) {
      var cfg = this.config, p = this.profileDef();
      /* NUNCA ler window.devicePixelRatio aqui: o getter do loader.js chama
       * effectiveDpr => recursão infinita (RangeError). Usa o cache do boot. */
      var native = (util.nativeDpr != null) ? util.nativeDpr : 1;
      if (cfg.resMode === 'custom') {
        if (!cssW || cssW <= 0) return p.dpr || 1;
        return util.clamp(cfg.customWidth / cssW, 0.25, 4);
      }
      if (p.dpr == null) return util.clamp(native, 0.5, p.dprCap || 2);
      return util.clamp(p.dpr, 0.25, 4);
    },

    /* Alvo interno [w,h] a partir do tamanho CSS e do modo. */
    targetInternal: function (cssW, cssH) {
      var cfg = this.config;
      if (cssW <= 0 || cssH <= 0) return [0, 0];
      if (cfg.resMode === 'custom') {
        var w = util.clamp(Math.round(cfg.customWidth), 160, 4096);
        var h = util.clamp(Math.round(w * cssH / cssW), 160, 4096);
        return [w, h];
      }
      var dpr = this.effectiveDpr(cssW);
      return [
        util.clamp(Math.round(cssW * dpr), 160, 4096),
        util.clamp(Math.round(cssH * dpr), 160, 4096)
      ];
    },

    /* ------------------- visuals (stretch/saturação) ---------------- */
    applyVisuals: function () {
      var cfg = this.config;
      var root = document.documentElement;
      var stretchScale = 1 + (util.clamp(cfg.stretch, 0, 100) / 100) * 0.25; /* 0-100 => 1.00-1.25 */
      root.style.setProperty('--stretch-scale', String(stretchScale));
      var sat = util.clamp(cfg.saturation, 0, 200);
      var canvas = document.querySelector('#stage canvas');
      if (canvas) {
        /* filtro só quando != 100% (filter em canvas WebGL custa GPU) */
        canvas.style.filter = (sat === 100) ? '' : 'saturate(' + (sat / 100) + ')';
      }
    },

    /* Teclas na tela: auto = mostra em touch */
    showKeysEffective: function () {
      var cfg = this.config;
      if (cfg.showKeys != null) return !!cfg.showKeys;
      return util.isMobile();
    }
  };
})();