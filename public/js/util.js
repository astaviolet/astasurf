/* ============================================================================
 * astasurf — util.js
 * Utilitários compartilhados da camada de mod (código 100% nosso, nada aqui
 * toca nos arquivos originais do build em public/build/).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};

  var util = AS.util = {};

  util.$ = function (sel, root) { return (root || document).querySelector(sel); };
  util.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  util.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };

  util.isMobile = function () {
    var ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(ua)) return true;
    try {
      return navigator.maxTouchPoints > 1 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    } catch (e) { return false; }
  };

  /* localStorage tolerante a falhas (modo privado, cota cheia etc.) */
  util.storage = {
    get: function (key, fallback) {
      try {
        var v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); return true; }
      catch (e) { return false; }
    },
    del: function (key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
  };

  /* formata ms como "12.345" (segundos com 3 casas) ou "m:ss.mmm" */
  util.fmtMs = function (ms) {
    if (!isFinite(ms) || ms < 0) ms = 0;
    var s = ms / 1000;
    if (s < 60) return s.toFixed(3);
    var m = Math.floor(s / 60);
    s -= m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  };

  util.fmtBytes = function (n) {
    if (n == null) return '?';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  };

  var toastEl = null, toastTimer = null;
  util.toast = function (msg, ms) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg);
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 2600);
  };

  util.download = function (filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch (e) { util.toast('Falha ao exportar: ' + e.message); }
  };

  /* Carrega <script> sob demanda e resolve no onload */
  util.loadScript = function (src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(src); };
      s.onerror = function () { reject(new Error('Falha ao carregar ' + src)); };
      document.head.appendChild(s);
    });
  };

  /* Query string simples (?city=x&profile=y) */
  util.query = function () {
    var out = {};
    (location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      out[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
    });
    return out;
  };

  /* Event bus mínimo (sem dependências) */
  var listeners = {};
  AS.bus = {
    on: function (evt, fn) {
      (listeners[evt] = listeners[evt] || []).push(fn);
      return function () { AS.bus.off(evt, fn); };
    },
    off: function (evt, fn) {
      var l = listeners[evt]; if (!l) return;
      var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
    },
    emit: function (evt, payload) {
      var l = (listeners[evt] || []).slice();
      for (var i = 0; i < l.length; i++) {
        try { l[i](payload); } catch (e) { console.error('[bus]', evt, e); }
      }
    }
  };
})();