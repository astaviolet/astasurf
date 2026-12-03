/* ============================================================================
 * astasurf — bridge.js
 * Clean-room stub do PokiSDK + máquina de estados da run.
 *
 * Por que existe: o build compilado da Kiloo (verificado por auditoria em
 * SanFrancisco.wasm.framework.unityweb) chama PokiSDK.* e window.commercialBreak
 * para telemetria/ads do portal original. Sem stub, essas chamadas estouram
 * TypeError dentro do runtime e o jogo pode travar na inicialização.
 *
 * Bônus: como o jogo passa a nos chamar, esse stub vira um BARRAMENTO DE EVENTOS
 * da run — gameplayStart/Stop e roundStart/End dão ao cronômetro do HUD o
 * instante exato de início/fim da corrida (inclusive na batida).
 *
 * Nenhum arquivo do build é editado; o stub é definido ANTES do instantiate.
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var bus = AS.bus;

  /* ----------------------- estado da run (nossa) ---------------------- */
  var run = AS.run = {
    running: false,
    startedAt: 0,          // performance.now() do início da run atual
    lastDurationMs: null,  // duração da run anterior
    endReason: null,       // 'crash' | 'coin' | 'stop-event' | null
    runCount: 0,
    events: []             // log curto dos eventos de bridge (debug/calibração)
  };

  function logEvent(name, args) {
    run.events.push({ t: performance.now(), name: name, args: args });
    if (run.events.length > 200) run.events.shift();
    bus.emit('bridge:event', { name: name, args: args, t: run.events[run.events.length - 1].t });
  }

  function startRun(source) {
    if (run.running) return;
    run.running = true;
    run.startedAt = performance.now();
    run.endReason = null;
    run.runCount++;
    bus.emit('run:start', { source: source, at: run.startedAt });
  }

  function stopRun(reason, source) {
    if (!run.running) return;
    run.running = false;
    run.endReason = reason || 'stop-event';
    run.lastDurationMs = performance.now() - run.startedAt;
    bus.emit('run:stop', { reason: run.endReason, durationMs: run.lastDurationMs, source: source });
  }

  AS.runApi = { start: startRun, stop: stopRun };

  /* ------------------------- PokiSDK clean-room ----------------------- */
  /* Métodos extraídos do framework oficial (grep em wasm.framework.unityweb):
   * gameLoadingStart/Finished, gameplayStart/Stop, roundStart/End, happyTime,
   * customEvent(noun, verb, json), displayAd, destroyAd, gameInteractive,
   * setPlayerAge, togglePlayerAdvertisingConsent. Todos no-op + log. */
  function noopMethod(name) {
    return function () {
      var args = Array.prototype.slice.call(arguments).map(function (a) {
        return (typeof a === 'string' || typeof a === 'number') ? a : String(a);
      });
      logEvent(name, args);

      /* ---- eventos que viram estado da run ---- */
      if (name === 'gameplayStart' || name === 'roundStart') startRun('poki:' + name);
      if (name === 'gameplayStop' || name === 'roundEnd') stopRun('stop-event', 'poki:' + name);

      /* ---- customEvent pode carregar eventos de moeda (ver nocoin.js) ---- */
      if (name === 'customEvent') {
        var noun = args[0] || '', verb = args[1] || '', payload = args[2] || '';
        var data = null;
        try { data = JSON.parse(payload); } catch (e) { /* payload não-JSON */ }
        bus.emit('run:custom', { noun: noun, verb: verb, json: data, raw: payload });
      }
      return undefined;
    };
  }

  var POKI_METHODS = [
    'gameLoadingStart', 'gameLoadingFinished', 'gameplayStart', 'gameplayStop',
    'roundStart', 'roundEnd', 'happyTime', 'customEvent', 'displayAd',
    'destroyAd', 'gameInteractive', 'setPlayerAge', 'togglePlayerAdvertisingConsent'
  ];

  var stub = { __astasurfCleanroom: true, version: '1.0' };
  POKI_METHODS.forEach(function (m) { stub[m] = noopMethod(m); });
  window.PokiSDK = stub;

  /* O framework também chama window.commercialBreak()/window.rewardedBreak() */
  window.commercialBreak = function () { logEvent('commercialBreak', []); };
  window.rewardedBreak = function () { logEvent('rewardedBreak', []); };

  /* initPokiBridge é definido pelo próprio framework; se ele tentar chamar
   * algo em PokiSDK durante a inicialização, o stub já responde. */
})();