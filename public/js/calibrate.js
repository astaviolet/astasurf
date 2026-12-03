/* ============================================================================
 * astasurf — calibrate.js
 * Ferramentas de calibração do No Coin (diferação de memória estilo
 * GameGuardian, mas no navegador e sem tocar no binário):
 *
 *  - moeda:   snapshot da região de memória -> jogador coleta moedas ->
 *             "marcar" -> diff (int32, por chunks p/ não travar a UI) ->
 *             candidatos com delta +1/+2 -> salvar endereço no perfil.
 *  - bridge:  log ao vivo dos eventos PokiSDK.customEvent -> marcar o evento
 *             de moeda -> regex salva (No Coin com calibração zero).
 *  - crash (experimental): diff antes/depois de uma batida natural para
 *             candidatos de "fim de run" (ação endrun).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var cal = AS.calibrate = { open: open, close: close, isOpen: false };

  var root = null, state = null;

  function memoryInfo() {
    var m = AS.loader.memory;
    if (!m || !m.buffer) return null;
    var regionBytes = Math.min(m.buffer.byteLength, (AS.profiles.config.calibRegionMB || 96) * 1024 * 1024);
    /* alinhar a 4 bytes */
    regionBytes = regionBytes & ~3;
    return { memory: m, bytes: regionBytes, ints: regionBytes >> 2 };
  }

  function snapshot(info) {
    var src = new Int32Array(info.memory.buffer, 0, info.ints);
    /* copia p/ não depender do buffer vivo (grow/detach) */
    return new Int32Array(src);
  }

  function open() {
    if (cal.isOpen) return;
    cal.isOpen = true;
    root = root || util.$('#calibrate');
    root.innerHTML = '';
    root.classList.add('open');

    var info = memoryInfo();
    var wrap = document.createElement('div');
    wrap.className = 'panel calib-panel scrollable';
    wrap.innerHTML =
      '<div class="panel-head"><strong>Calibração No Coin</strong>' +
      '<button class="x" id="calib-x">×</button></div>' +
      '<div class="panel-body" id="calib-body"></div>';
    root.appendChild(wrap);
    util.$('#calib-x').addEventListener('click', close);

    var body = util.$('#calib-body', wrap);
    if (!info) {
      body.innerHTML = '<p class="muted">Memória wasm ainda não disponível. Inicie o jogo e abra a calibração de novo.</p>';
      return;
    }
    body.innerHTML =
      '<p class="muted">Memória do jogo: <b>' + util.fmtBytes(info.memory.buffer.byteLength) + '</b> — ' +
      'região calibrável: <b>' + util.fmtBytes(info.bytes) + '</b> ' +
      '(ajuste em Configurações → Região calibração).</p>' +
      '<div class="row">' +
      '<button id="cal-coin">Calibrar MOEDA</button>' +
      '<button id="cal-bridge">Log de eventos (bridge)</button>' +
      '<button id="cal-crash">Calibrar FIM DE RUN (experimental)</button>' +
      '</div><div id="cal-status" class="muted"></div><div id="cal-out"></div>';

    util.$('#cal-coin').addEventListener('click', function () { coinFlow(info, body); });
    util.$('#cal-bridge').addEventListener('click', function () { bridgeFlow(body); });
    util.$('#cal-crash').addEventListener('click', function () { crashFlow(info, body); });
  }

  function close() {
    if (!cal.isOpen) return;
    cal.isOpen = false;
    if (root) { root.classList.remove('open'); root.innerHTML = ''; }
    state = null;
  }

  function status(txt) { var s = util.$('#cal-status'); if (s) s.textContent = txt; }

  /* ------------------------- fluxo: MOEDA ----------------------------- */
  function coinFlow(info, body) {
    var out = util.$('#cal-out', body);
    out.innerHTML = '';
    state = { mode: 'coin', info: info, snapA: null };
    out.innerHTML =
      '<ol class="steps">' +
      '<li>Clique <b>Iniciar snapshot</b>.</li>' +
      '<li>Jogue e <b>colete 1 ou mais moedas</b> (espere o contador mudar).</li>' +
      '<li>Clique <b>Marcar</b> — o diff roda em chunks, a UI não trava.</li>' +
      '</ol>' +
      '<div class="row"><button id="c1">1. Iniciar snapshot</button>' +
      '<button id="c2" disabled>2. Marcar</button></div><div id="cprog" class="muted"></div>';
    util.$('#c1').addEventListener('click', function () {
      try {
        state.snapA = snapshot(info);
        util.$('#c1').disabled = true;
        util.$('#c2').disabled = false;
        status('Snapshot tirado (' + util.fmtBytes(state.snapA.byteLength) + '). Colete moedas e clique Marcar.');
      } catch (e) { status('Erro: ' + e.message); }
    });
    util.$('#c2').addEventListener('click', function () {
      if (!state || !state.snapA) return;
      util.$('#c2').disabled = true;
      diffChunked(state.snapA, snapshot(info), info.ints, function (p) {
        status('Diff… ' + Math.round(p * 100) + '%');
      }, function (cands) {
        renderCandidates(cands, function (addr) {
          AS.profiles.extra.nocoin = AS.profiles.extra.nocoin || {};
          AS.profiles.extra.nocoin.coinAddr = addr;
          AS.profiles.save();
          status('Salvo: coinAddr = ' + addr + ' (0x' + addr.toString(16) + '). Ative o No Coin nas configurações.');
        });
      });
    });
  }

  /* diff int32 em chunks (4M por tick) — delta +1/+2 (moeda) */
  function diffChunked(a, b, n, onProgress, done) {
    var out = [];
    var i = 0, CHUNK = 4 * 1024 * 1024;
    function step() {
      var end = Math.min(n, i + CHUNK);
      for (; i < end; i++) {
        var d = b[i] - a[i];
        if (d === 1 || d === 2) out.push({ addr: i * 4, before: a[i], after: b[i], delta: d });
        if (out.length >= 400) { i = n; break; }
      }
      onProgress(n ? i / n : 1);
      if (i < n) setTimeout(step, 0);
      else done(out);
    }
    setTimeout(step, 0);
  }

  function renderCandidates(cands, onPick) {
    var out = util.$('#cal-out');
    if (!cands.length) {
      out.innerHTML = '<p class="muted">Nenhum candidato +1/+2 na região. Aumente a região de calibração ou colete mais moedas antes de marcar.</p>';
      return;
    }
    var html = '<p><b>' + cands.length + ' candidatos</b> (delta +1/+2). O do contador de moedas normalmente aumenta junto com o seu pickup. Toque para salvar:</p><div class="cands">';
    cands.slice(0, 120).forEach(function (c, idx) {
      html += '<button class="cand" data-addr="' + c.addr + '">#' + idx + ' · 0x' + c.addr.toString(16) + ' (' + c.addr + ') · ' + c.before + '→' + c.after + '</button>';
    });
    html += '</div>';
    out.innerHTML = html;
    util.$$('.cand', out).forEach(function (btn) {
      btn.addEventListener('click', function () { onPick(parseInt(btn.getAttribute('data-addr'), 10)); });
    });
  }

  /* ------------------------- fluxo: BRIDGE ---------------------------- */
  function bridgeFlow(body) {
    var out = util.$('#cal-out', body);
    out.innerHTML = '<p class="muted">Eventos <b>PokiSDK.customEvent</b> ao vivo. Jogue; se aparecer evento de moeda, copie o texto e salve como regex (case-insensitive).</p>' +
      '<div class="row"><input id="bm" placeholder="regex p/ evento de moeda (ex.: coin)" style="flex:1"><button id="bmsave">Salvar matcher</button></div>' +
      '<div id="blog" class="log scrollable"></div>';
    var log = util.$('#blog', out);
    var off = AS.bus.on('run:custom', function (ev) {
      var line = document.createElement('div');
      line.textContent = ev.noun + ' | ' + ev.verb + ' | ' + String(ev.raw).slice(0, 80);
      log.appendChild(line);
      while (log.childNodes.length > 200) log.removeChild(log.firstChild);
      log.scrollTop = log.scrollHeight;
    });
    util.$('#bmsave').addEventListener('click', function () {
      var v = util.$('#bm').value.trim();
      if (!v) return;
      try { new RegExp(v, 'i'); } catch (e) { status('Regex inválida: ' + e.message); return; }
      AS.profiles.extra.nocoin = AS.profiles.extra.nocoin || {};
      AS.profiles.extra.nocoin.bridgeMatch = v;
      AS.profiles.save();
      status('Matcher de bridge salvo: /' + v + '/i');
      off();
    });
  }

  /* ----------------------- fluxo: CRASH (exp.) ------------------------ */
  function crashFlow(info, body) {
    var out = util.$('#cal-out', body);
    out.innerHTML =
      '<p class="muted"><b>Experimental.</b> 1) Inicie snapshot → 2) jogue e sofra UMA batida natural → ' +
      '3) clique Marcar assim que o game-over aparecer. Candidatos = endereços que mudaram. ' +
      'Sem garantia de qual é o "fim de run" — teste com No Coin em action=endrun.</p>' +
      '<div class="row"><button id="x1">1. Iniciar snapshot</button><button id="x2" disabled>2. Marcar (pós-batida)</button></div><div id="xprog" class="muted"></div>';
    var snapA = null;
    util.$('#x1').addEventListener('click', function () {
      snapA = snapshot(info);
      util.$('#x1').disabled = true;
      util.$('#x2').disabled = false;
      status('Snapshot A pronto. Sofra uma batida e marque depois do game-over.');
    });
    util.$('#x2').addEventListener('click', function () {
      if (!snapA) return;
      util.$('#x2').disabled = true;
      var b = snapshot(info);
      var changes = [];
      var i = 0, CHUNK = 4 * 1024 * 1024;
      (function step() {
        var end = Math.min(info.ints, i + CHUNK);
        for (; i < end; i++) {
          if (a0(snapA, i) !== b[i]) changes.push({ addr: i * 4, before: snapA[i], after: b[i] });
          if (changes.length >= 300) { i = info.ints; break; }
        }
        status('Diff crash… ' + Math.round(100 * i / info.ints) + '%');
        if (i < info.ints) setTimeout(step, 0);
        else {
          var html = '<p><b>' + changes.length + ' mudanças.</b> Toque para salvar como crashAddr ( experimental ):</p><div class="cands">';
          changes.slice(0, 150).forEach(function (c, idx) {
            html += '<button class="cand" data-addr="' + c.addr + '">#' + idx + ' · 0x' + c.addr.toString(16) + ' · ' + c.before + '→' + c.after + '</button>';
          });
          html += '</div>';
          out.innerHTML = html;
          util.$$('.cand', out).forEach(function (btn) {
            btn.addEventListener('click', function () {
              AS.profiles.extra.nocoin = AS.profiles.extra.nocoin || {};
              AS.profiles.extra.nocoin.crashAddr = parseInt(btn.getAttribute('data-addr'), 10);
              AS.profiles.save();
              status('crashAddr salvo: 0x' + (AS.profiles.extra.nocoin.crashAddr).toString(16) + ' — teste com action=endrun.');
            });
          });
        }
      })();
    });
  }
  function a0(arr, i) { return arr[i]; }
})();