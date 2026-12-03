/* ============================================================================
 * astasurf — util.js
 * Utilitários compartilhados da camada de mod (código 100% nosso, nada aqui
 * toca nos arquivos originais do build em public/build/).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};

  var util = AS.util = {};
  /* DPR NATIVO do aparelho, capturado no boot (antes de qualquer override).
   * TODO código da nossa camada deve ler daqui — NUNCA window.devicePixelRatio
   * depois que o loader.js instala o override (senão recursão => RangeError). */
  util.nativeDpr = window.devicePixelRatio || 1;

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

  /* --------------------- diagnóstico de crash (capture global) ----------
   * Todo erro não-capturado (incl. RangeError "Maximum call stack size
   * exceeded") vira um registro com stack completa + overlay com botão
   * Copiar — o usuário manda o texto e a causa exata (arquivo:linha) vem
   * junto. Os registros também saem no export de medições (hud.exportStats).
   * -------------------------------------------------------------------- */
  var diag = util.errors = [];
  var diagOverlay = null, diagBody = null, diagQueue = [];

  function diagEnsureOverlay() {
    if (diagOverlay || !document.body) return;
    diagOverlay = document.createElement('div');
    diagOverlay.id = 'diag-overlay';
    diagOverlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(12,10,14,.97);color:#ffd9d9;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:14px;overflow:auto;-webkit-overflow-scrolling:touch';
    var head = document.createElement('div');
    head.style.cssText = 'display:flex;gap:8px;margin-bottom:10px;position:sticky;top:0;background:rgba(12,10,14,.97);padding-bottom:8px';
    var mk = function (label, bg, fn) {
      var b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'flex:1;padding:10px;border:0;border-radius:10px;background:' + bg + ';color:#111;font-weight:700;font-size:14px';
      b.addEventListener('click', fn);
      return b;
    };
    head.appendChild(mk('📋 Copiar', '#ffd23e', function () {
      var text = diagBody ? diagBody.textContent : '';
      var done = function () { if (util.toast) util.toast('Diagnóstico copiado — cola no chat!', 2600); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
        } else { fallbackCopy(text); done(); }
      } catch (e) { fallbackCopy(text); done(); }
    }));
    head.appendChild(mk('Fechar', '#8a8a92', function () { diagOverlay.style.display = 'none'; }));
    diagBody = document.createElement('pre');
    diagBody.style.cssText = 'white-space:pre-wrap;word-break:break-word;margin:0';
    diagOverlay.appendChild(head);
    diagOverlay.appendChild(diagBody);
    document.body.appendChild(diagOverlay);
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) { /* usuário pode selecionar manualmente no overlay */ }
  }

  util.reportError = function (info) {
    var rec = {
      t: new Date().toISOString(),
      name: info.name || 'Error',
      msg: String(info.msg || 'erro desconhecido'),
      file: info.file || '',
      line: info.line || 0,
      col: info.col || 0,
      stack: String(info.stack || '').split('\n').slice(0, 14).join('\n'),
      ua: navigator.userAgent,
      url: location.href
    };
    diag.push(rec);
    if (diag.length > 30) diag.shift();
    console.error('[diag]', rec.name + ': ' + rec.msg, rec.file + ':' + rec.line, rec.stack);
    if (diagQueue.length === 0) diagQueue = diag.slice();
    diagEnsureOverlay();
    if (diagBody) {
      diagBody.textContent = diagQueue.map(function (r, i) {
        return '─ erro ' + (i + 1) + ' ─\n' + r.name + ': ' + r.msg +
          (r.file ? '\nem ' + r.file + ':' + r.line + ':' + r.col : '') +
          (r.stack ? '\n' + r.stack : '') + '\n';
      }).join('\n') + '\nUA: ' + rec.ua + '\nURL: ' + rec.url;
    }
    if (diagOverlay) diagOverlay.style.display = 'block';
  };
})();