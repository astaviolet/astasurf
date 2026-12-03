/* ============================================================================
 * astasurf — nocoin.js
 * Modo No Coin — duas fontes de detecção de moeda, zero edição de binário:
 *
 *  1) BRIDGE (calibração zero): o jogo chama PokiSDK.customEvent(noun, verb,
 *     json) em eventos internos. Se algum evento carregar "coin", disparamos
 *     a ação na hora. (O stub clean-room loga tudo; a calibração mostra o log
 *     ao vivo e deixa você marcar o evento de moeda.)
 *
 *  2) MEMÓRIA (calibração única): capturamos o WebAssembly.Memory do jogo
 *     (Module.wasmMemory / hook no construtor) e vigiamos o endereço do
 *     contador de moedas (achado com tools de calibração embutidas —
 *     calibrate.js, diffeencial como um GameGuardian de navegador). Quando o
 *     valor incrementa durante a run => ação:
 *       - freeze : escreve o valor anterior de volta (moeda não acumula);
 *       - endrun : escreve o endereço "de fim de run" calibrado (experimental).
 *
 * Limitação honesta (docs/nocoin.md): em build 100% original não existe API
 * JS pública de "moeda coletada" nem de "game over"; por isso a memória é o
 * caminho, e a calibração é feita uma vez, no aparelho, com as ferramentas
 * que nós mesmos embutimos.
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var nocoin = AS.nocoin = {
    memory: null,
    view: null,          // Int32Array sobre memory.buffer (LE — wasm é LE)
    timer: 0,
    lastValues: {},      // addr -> último valor visto
    triggers: 0,
    bridgeSeen: false,
    _lastBuffer: null
  };

  function extra() { return AS.profiles.extra; }
  function watchAddr() { var e = extra(); return (e && e.nocoin && e.nocoin.coinAddr) || null; }
  function crashAddr() { var e = extra(); return (e && e.nocoin && e.nocoin.crashAddr) || null; }
  function bridgeMatch() { var e = extra(); return (e && e.nocoin && e.nocoin.bridgeMatch) || null; }

  nocoin.attach = function (module) {
    nocoin.memory = module.wasmMemory || AS.loader.memory || null;
    nocoin.view = null;
    nocoin._lastBuffer = null;
    if (!nocoin.timer) {
      nocoin.timer = setInterval(poll, 150);
    }
  };

  /* Recria a view se a memória grew (buffer detacha). */
  function ensureView() {
    var m = nocoin.memory;
    if (!m || !m.buffer) return null;
    if (!nocoin.view || nocoin._lastBuffer !== m.buffer) {
      try {
        nocoin.view = new Int32Array(m.buffer);
        nocoin._lastBuffer = m.buffer;
      } catch (e) { return null; }
    }
    return nocoin.view;
  }

  function readInt(addr) {
    var v = ensureView();
    if (!v) return null;
    var i = addr >> 2;
    if (i < 0 || i >= v.length) return null;
    return v[i];
  }

  function writeInt(addr, value) {
    var m = nocoin.memory;
    if (!m || !m.buffer) return false;
    try {
      var dv = new DataView(m.buffer);
      dv.setInt32(addr, value | 0, true); /* little-endian */
      return true;
    } catch (e) { return false; }
  }

  function action(reason, info) {
    var cfg = AS.profiles.config;
    nocoin.triggers++;
    AS.bus.emit('nocoin:trigger', { reason: reason, info: info, action: cfg.nocoinAction });
    var act = cfg.nocoinAction || 'freeze';
    if (act === 'endrun') {
      var ca = crashAddr();
      if (ca != null) {
        var v = readInt(ca);
        if (writeInt(ca, (v != null ? v : 0) ^ 1) || writeInt(ca, 1)) {
          util.toast('No Coin: fim da run forçado', 1500);
          return;
        }
      }
      /* sem crashAddr calibrado => freeze de fallback + aviso honesto */
      util.toast('No Coin: "endrun" sem endereço calibrado — use freeze (veja docs/nocoin.md)', 3200);
    }
    /* freeze: se soubermos o valor anterior (vigilância de memória), devolve */
    if (info && info.addr != null && info.prev != null) {
      if (writeInt(info.addr, info.prev)) {
        util.toast('No Coin: moeda zerada', 1200);
        return;
      }
    }
    util.toast('No Coin: evento capturado (' + reason + ')', 1500);
  }

  function poll() {
    if (!AS.profiles.config.nocoin) return;
    if (!AS.run.running) {
      /* mesmo parado, atualiza a linha de base p/ não dar falso positivo */
      var a0 = watchAddr();
      if (a0 != null) { var v0 = readInt(a0); if (v0 != null) nocoin.lastValues[a0] = v0; }
      return;
    }
    var addr = watchAddr();
    if (addr == null) return;
    var v = readInt(addr);
    if (v == null) return;
    var prev = nocoin.lastValues[addr];
    nocoin.lastValues[addr] = v;
    if (prev == null) return;
    var delta = v - prev;
    /* moeda: incrementos pequenos (+1..+50 por pickup/múltiplas) */
    if (delta > 0 && delta <= 50) {
      action('memory', { addr: addr, prev: prev, now: v, delta: delta });
    }
  }

  /* Fonte 1: bridge customEvent (calibração zero se o jogo emitir evento de moeda) */
  AS.bus.on('run:custom', function (ev) {
    nocoin.bridgeSeen = true;
    if (!AS.profiles.config.nocoin) return;
    var matcher = bridgeMatch();
    var hay = (ev.noun + ' ' + ev.verb + ' ' + (ev.raw || '')).toLowerCase();
    var hit = matcher ? new RegExp(matcher, 'i').test(hay) : /coin/.test(hay);
    if (hit) action('bridge', { noun: ev.noun, verb: ev.verb });
  });

  nocoin.status = function () {
    var m = nocoin.memory;
    return {
      enabled: !!AS.profiles.config.nocoin,
      action: AS.profiles.config.nocoinAction,
      memoryAvailable: !!(m && m.buffer),
      memoryBytes: (m && m.buffer) ? m.buffer.byteLength : 0,
      coinAddr: watchAddr(),
      crashAddr: crashAddr(),
      bridgeMatch: bridgeMatch(),
      bridgeSeen: nocoin.bridgeSeen,
      triggers: nocoin.triggers
    };
  };

  nocoin.readInt = readInt;
  nocoin.writeInt = writeInt;
  nocoin.ensureView = ensureView;
})();