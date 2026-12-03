/* ============================================================================
 * astasurf — input.js
 * Input 0 delay:
 *  - Toque: o jogo recebe os eventos REAIS (nenhum stopPropagation no canvas);
 *    nós só garantimos ausência de scroll/zoom/gesture (touch-action:none no
 *    CSS + preventDefault em touchmove/gesturestart com passive:false) e
 *    fazemos o reconhecimento de swipe no PRIMEIRO movimento que cruza o
 *    limiar (ajustável), sem debounce e sem esperar requestAnimationFrame.
 *  - Teclas na tela: pointerdown dispara keydown sintético na hora (com
 *    keyCode via defineProperty, compatível com o JSEvents do Emscripten) e
 *    segura até pointerup/cancel — multi-touch por pointerId.
 *  - Desktop: keydown cru (capture), sem debounce; só luz no HUD + teclas
 *    do jogo (R restart, H esconder HUD).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var input = AS.input = {
    swipeState: null,
    heldKeys: {},
    KEY_CODES: {
      up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
      jump: { key: ' ', code: 'Space', keyCode: 32 },
      pause: { key: 'Escape', code: 'Escape', keyCode: 27 }
    }
  };

  function emitKey(name, down) {
    AS.bus.emit('input:key', { key: name, down: down });
  }

  /* --------------------- tecla sintética p/ o Unity -------------------- */
  input.syntheticKey = function (type, name) {
    var def = input.KEY_CODES[name];
    if (!def) return;
    var target = (AS.loader && AS.loader.canvas) || document.body;
    var ev;
    try {
      ev = new KeyboardEvent(type, {
        key: def.key, code: def.code, bubbles: true, cancelable: true,
        composed: true, view: window
      });
      /* keyCode/which não são padrão no construtor — define via getter */
      Object.defineProperty(ev, 'keyCode', { get: function () { return def.keyCode; } });
      Object.defineProperty(ev, 'which', { get: function () { return def.keyCode; } });
    } catch (e) {
      ev = document.createEvent('Event');
      ev.initEvent(type, true, true);
      try {
        Object.defineProperty(ev, 'keyCode', { get: function () { return def.keyCode; } });
        Object.defineProperty(ev, 'which', { get: function () { return def.keyCode; } });
      } catch (e2) { /* ignore */ }
    }
    target.dispatchEvent(ev);
  };

  input.pressKey = function (name) {
    if (input.heldKeys[name]) return;
    input.heldKeys[name] = true;
    input.syntheticKey('keydown', name);
    emitKey(name, true);
  };
  input.releaseKey = function (name) {
    if (!input.heldKeys[name]) return;
    delete input.heldKeys[name];
    input.syntheticKey('keyup', name);
    emitKey(name, false);
  };

  /* Tap sintético (touch + mouse como fallback) — usado no restart. */
  input.dispatchTap = function (target, x, y) {
    try {
      if (typeof Touch === 'function') {
        var t = new Touch({ identifier: Date.now(), target: target, clientX: x, clientY: y, pageX: x, pageY: y });
        var mk = function (type) {
          var ev = new TouchEvent(type, {
            bubbles: true, cancelable: true, composed: true, view: window,
            touches: type === 'touchend' ? [] : [t],
            targetTouches: type === 'touchend' ? [] : [t],
            changedTouches: [t]
          });
          target.dispatchEvent(ev);
        };
        mk('touchstart'); mk('touchend');
      }
      var me = function (type, Ctor) {
        var ev = new Ctor(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y });
        target.dispatchEvent(ev);
      };
      me('pointerdown', window.PointerEvent || MouseEvent);
      me('pointerup', window.PointerEvent || MouseEvent);
      me('mousedown', MouseEvent);
      me('mouseup', MouseEvent);
      me('click', MouseEvent);
    } catch (e) { /* se falhar, o restart cai no reload */ }
  };

  /* ------------------------- swipe no primeiro movimento --------------- */
  function swipeThreshold() { return util.clamp(AS.profiles.config.swipeThreshold, 8, 96); }

  function onPointerDown(e) {
    /* não intercepta: só registra. O evento continua Fluindo p/ o canvas. */
    if (input.swipeState) return;
    input.swipeState = { id: e.pointerId, x0: e.clientX, y0: e.clientY, fired: false };
  }

  function onPointerMove(e) {
    var s = input.swipeState;
    if (!s || s.id !== e.pointerId || s.fired) return;
    var dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    var th = swipeThreshold();
    if (Math.abs(dx) < th && Math.abs(dy) < th) return;
    /* DISPARO NO PRIMEIRO MOVIMENTO QUE CRUZA O LIAR — sem esperar nada. */
    s.fired = true;
    var dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    AS.bus.emit('input:swipe', { dir: dir, dx: dx, dy: dy, t: performance.now() });
    emitKey(dir, true);
    setTimeout(function () { emitKey(dir, false); }, 90);
  }

  function onPointerUp(e) {
    if (input.swipeState && input.swipeState.id === e.pointerId) input.swipeState = null;
  }

  /* ------------------------------ bind --------------------------------- */
  input.init = function () {
    var stage = util.$('#stage');
    if (!stage) return;

    /* Passivos para reconhecimento (zero custo, zero delay) */
    stage.addEventListener('pointerdown', onPointerDown, { passive: true });
    stage.addEventListener('pointermove', onPointerMove, { passive: true });
    stage.addEventListener('pointerup', onPointerUp, { passive: true });
    stage.addEventListener('pointercancel', onPointerUp, { passive: true });

    /* touchmove/gesture: cancela scroll, pull-to-refresh e pinch/zoom.
     * passive:false + preventDefault. NÃO tocamos em touchstart (o jogo
     * precisa do fluxo de eventos intacto). */
    var stop = function (e) { e.preventDefault(); };
    stage.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('touchmove', function (e) {
      /* bloqueia scroll da página inteira fora de painéis roláveis */
      if (!e.target.closest || !e.target.closest('.scrollable')) e.preventDefault();
    }, { passive: false });
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('gesturechange', stop, { passive: false });

    /* Teclas na tela (botões do HUD) — pointerdown dispara na hora */
    util.$$('#keys [data-key]').forEach(function (btn) {
      var name = btn.getAttribute('data-key');
      var activePointer = null;
      btn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        activePointer = e.pointerId;
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (name === 'jump' || name === 'pause') {
          input.syntheticKey('keydown', name);
          input.syntheticKey('keyup', name);
          emitKey(name, true);
          setTimeout(function () { emitKey(name, false); }, 90);
        } else {
          input.pressKey(name);
        }
        btn.classList.add('pressed');
      }, { passive: false });
      var up = function (e) {
        if (activePointer != null && e.pointerId !== activePointer) return;
        activePointer = null;
        btn.classList.remove('pressed');
        if (name !== 'jump' && name !== 'pause') input.releaseKey(name);
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      /* clique de mouse também funciona */
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    });

    /* Desktop: teclado cru, sem debounce */
    var keyName = function (code) {
      switch (code) {
        case 'ArrowUp': case 'KeyW': return 'up';
        case 'ArrowDown': case 'KeyS': return 'down';
        case 'ArrowLeft': case 'KeyA': return 'left';
        case 'ArrowRight': case 'KeyD': return 'right';
        case 'Space': return 'jump';
        default: return null;
      }
    };
    window.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.code === 'KeyR') { AS.loader.restart(); return; }
      if (e.code === 'KeyH') { AS.hud.toggle(); return; }
      var n = keyName(e.code);
      if (!n) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
      /* No desktop o jogo já recebe o keydown REAL; nós só acendemos o HUD. */
      emitKey(n, true);
    }, { capture: true, passive: false });
    window.addEventListener('keyup', function (e) {
      var n = keyName(e.code);
      if (n) emitKey(n, false);
    }, { capture: true, passive: true });
    window.addEventListener('blur', function () {
      for (var k in input.heldKeys) input.releaseKey(k);
    });
  };
})();