/* ============================================================================
 * astasurf — settings.js
 * Painel de configurações: perfis, resolução interna, stretch, saturação,
 * unlock de FPS, No Coin + calibração, seletor de cidade/mapa, export/import
 * de config, medições e limpeza de cache. Tudo persiste em localStorage e
 * os perfis são exportáveis (compartilhe seu setup).
 * ==========================================================================*/
(function () {
  'use strict';
  var AS = window.AS;
  var util = AS.util;

  var settings = AS.settings = { open: false };
  var root = null;

  var RUNTIME_KEYS = ['stretch', 'saturation', 'swipeThreshold', 'showKeys', 'nocoin', 'nocoinAction', 'resMode', 'customWidth', 'calibRegionMB'];

  settings.toggle = function () { settings.open ? settings.close() : settings.show(); };
  settings.close = function () {
    settings.open = false;
    if (root) root.classList.remove('open');
  };

  settings.show = function () {
    settings.open = true;
    root = util.$('#settings');
    if (!root) {
      root = document.createElement('div');
      root.id = 'settings';
      document.body.appendChild(root);
    }
    render();
    root.classList.add('open');
  };

  function seg(name, options, current) {
    return '<div class="seg" data-seg="' + name + '">' + options.map(function (o) {
      return '<button data-val="' + o[0] + '" class="' + (String(current) === String(o[0]) ? 'on' : '') + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }

  function slider(name, label, min, max, value, unit) {
    return '<div class="slider-row"><label>' + label + ': <b id="sv-' + name + '">' + value + (unit || '') + '</b></label>' +
      '<input type="range" id="sl-' + name + '" data-slider="' + name + '" min="' + min + '" max="' + max + '" value="' + value + '"></div>';
  }

  function check(name, label, on, hint) {
    return '<div class="check-row"><label><input type="checkbox" id="ck-' + name + '" data-check="' + name + '" ' + (on ? 'checked' : '') + '> ' + label + '</label>' +
      (hint ? '<div class="muted small">' + hint + '</div>' : '') + '</div>';
  }

  function render() {
    var cfg = AS.profiles.config;
    var pdef = AS.profiles.profileDef();
    var man = AS.loader.manifest || { cities: {} };
    var cityIds = Object.keys(man.cities || {});
    var cur = man.cities[cfg.city] || {};

    var html = '' +
      '<div class="panel settings-panel scrollable">' +
      '<div class="panel-head"><strong>Configurações</strong><span class="muted small">astasurf · camada de mod</span><button class="x" id="set-x">×</button></div>' +
      '<div class="panel-body">' +

      '<h3>Perfil de performance</h3>' +
      seg('profile', AS.profiles.order.map(function (k) { return [k, AS.profiles.list[k].label]; }), cfg.profile) +
      '<div class="muted small" id="prof-desc">' + pdef.desc + '</div>' +

      '<h3>Resolução interna</h3>' +
      seg('resMode', [['auto', 'Auto (DPR)'], ['custom', 'Custom']], cfg.resMode) +
      '<div class="row" id="custom-row" style="' + (cfg.resMode === 'custom' ? '' : 'display:none') + '">' +
      '<input type="number" id="in-customWidth" min="240" max="2560" step="8" value="' + cfg.customWidth + '" style="width:110px">' +
      '<button data-preset="480">480</button><button data-preset="608">608</button><button data-preset="720">720</button><button data-preset="832">832</button>' +
      '</div>' +
      '<div class="muted small">Interno atual: <b id="cur-internal">?</b> · upscale por CSS (truque do canvas 100%).</div>' +

      '<h3>Visual</h3>' +
      slider('stretch', 'Stretch horizontal', 0, 100, cfg.stretch, '%') +
      slider('saturation', 'Saturação', 0, 200, cfg.saturation, '%') +

      '<h3>Desempenho</h3>' +
      check('fpsUnlock', 'Unlock de FPS (sem teto artificial)', cfg.fpsUnlock,
        'O engine WebGL sigue o vsync do monitor (em tela 90/120 Hz o jogo já roda nesse rate). Não há cap extra nosso; cap interno do binário não pode ser removido sem editar o build (proibido pela regra "puro e real").') +
      check('swBrotli', 'Transferência Brotli (service worker)', cfg.swBrotli != null ? cfg.swBrotli : pdef.swBrotli,
        'Baixa .wasm/.data comprimidos (~4x menor no wasm) e cacheia o jogo no aparelho. Exige recarregar.') +

      '<h3>Input</h3>' +
      '<div class="check-row"><label>Teclas na tela: </label>' +
      seg('showKeys', [['auto', 'Auto'], ['1', 'Sim'], ['0', 'Não']], cfg.showKeys == null ? 'auto' : (cfg.showKeys ? '1' : '0')) + '</div>' +
      slider('swipeThreshold', 'Limiar de swipe', 8, 96, cfg.swipeThreshold, 'px') +
      '<div class="muted small">Disparo no primeiro movimento que cruza o limiar (pointermove, passive, sem debounce).</div>' +

      '<h3>Modo No Coin</h3>' +
      check('nocoin', 'Ativar No Coin', cfg.nocoin, 'Moeda detectada (bridge ou memória calibrada) dispara a ação abaixo.') +
      '<div class="row"><label>Ação: </label><select id="sel-nocoinAction">' +
      '<option value="freeze"' + (cfg.nocoinAction === 'freeze' ? ' selected' : '') + '>Zerar moeda (freeze)</option>' +
      '<option value="endrun"' + (cfg.nocoinAction === 'endrun' ? ' selected' : '') + '>Encerrar run (endrun — requer calibração)</option>' +
      '</select></div>' +
      '<div id="nocoin-status" class="muted small"></div>' +
      '<div class="row"><button id="btn-calibrate">Calibrar No Coin…</button>' +
      '<label class="small">Região: <input type="number" id="in-calibRegionMB" min="16" max="320" step="16" value="' + cfg.calibRegionMB + '" style="width:70px"> MB</label></div>' +

      '<h3>Cidade / mapa</h3>' +
      '<div class="row"><select id="sel-city" style="flex:1">' +
      cityIds.map(function (id) {
        var c = man.cities[id];
        return '<option value="' + id + '"' + (cfg.city === id ? ' selected' : '') + '>' + c.label + ' · ' + (c.productVersion || '?') + ' · ' + (c.status === 'present' ? 'no repo' : 'baixar (tool)') + '</option>';
      }).join('') +
      '</select><button id="btn-city">Trocar</button></div>' +
      '<div class="muted small" id="city-hint"></div>' +

      '<h3>Dados</h3>' +
      '<div class="row"><button id="btn-export">Exportar config</button><button id="btn-import">Importar</button><input type="file" id="file-import" accept=".json,application/json" style="display:none"></div>' +
      '<div class="row"><button id="btn-stats">Exportar medições (JSON)</button><button id="btn-cache">Limpar cache</button><button id="btn-reset">Reset</button></div>' +

      '<h3>Sobre / proveniência</h3>' +
      '<div class="muted small" id="about"></div>' +
      '<div class="row"><a class="btn-link" href="https://github.com/astaviolet/astasurf/blob/' + 'main' + '/docs/versao.md" target="_blank" rel="noopener">docs/versao.md (proveniência)</a></div>' +

      '</div></div>';

    root.innerHTML = html;
    util.$('#set-x').addEventListener('click', settings.close);

    /* ---------- perfil ---------- */
    util.$$('[data-seg="profile"] button', root).forEach(function (b) {
      b.addEventListener('click', function () {
        AS.profiles.set('profile', b.getAttribute('data-val'));
        AS.loader.applyProfileRuntime();
        util.$('#prof-desc').textContent = AS.profiles.profileDef().desc;
        util.$$('[data-seg="profile"] button', root).forEach(function (x) { x.classList.toggle('on', x === b); });
        util.toast('Perfil: ' + AS.profiles.profileDef().label + (AS.profiles.profileDef().antialias !== pdef.antialias ? ' (antialias exige reload p/ valer 100%)' : ''));
      });
    });

    /* ---------- resolução ---------- */
    util.$$('[data-seg="resMode"] button', root).forEach(function (b) {
      b.addEventListener('click', function () {
        AS.profiles.set('resMode', b.getAttribute('data-val'));
        util.$('#custom-row').style.display = AS.profiles.config.resMode === 'custom' ? '' : 'none';
        util.$$('[data-seg="resMode"] button', root).forEach(function (x) { x.classList.toggle('on', x === b); });
        AS.loader.applyResolution(true);
      });
    });
    /* ---------- showKeys ---------- */
    util.$$('[data-seg="showKeys"] button', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-val');
        AS.profiles.set('showKeys', v === 'auto' ? null : (v === '1'));
        util.$$('[data-seg="showKeys"] button', root).forEach(function (x) { x.classList.toggle('on', x === b); });
        var keys = util.$('#keys');
        if (keys) keys.style.display = AS.profiles.showKeysEffective() ? '' : 'none';
      });
    });

    var cw = util.$('#in-customWidth', root);
    if (cw) cw.addEventListener('change', function () {
      AS.profiles.set('customWidth', util.clamp(parseInt(cw.value, 10) || 608, 240, 2560));
      AS.loader.applyResolution(true);
    });
    util.$$('[data-preset]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        cw.value = b.getAttribute('data-preset');
        AS.profiles.set('customWidth', parseInt(cw.value, 10));
        AS.profiles.set('resMode', 'custom');
        util.$('#custom-row').style.display = '';
        AS.loader.applyResolution(true);
      });
    });

    /* ---------- sliders ---------- */
    util.$$('[data-slider]', root).forEach(function (sl) {
      var name = sl.getAttribute('data-slider');
      sl.addEventListener('input', function () {
        var v = parseInt(sl.value, 10);
        AS.profiles.set(name, v);
        var lab = util.$('#sv-' + name, root);
        if (lab) lab.textContent = v + (name === 'swipeThreshold' ? 'px' : '%');
        if (name === 'stretch' || name === 'saturation') AS.profiles.applyVisuals();
      });
    });

    /* ---------- checkboxes/selects ---------- */
    util.$$('[data-check]', root).forEach(function (ck) {
      var name = ck.getAttribute('data-check');
      ck.addEventListener('change', function () {
        if (name === 'swBrotli') {
          AS.profiles.set('swBrotli', ck.checked);
          util.toast('Recarregando p/ aplicar service worker…');
          setTimeout(function () { location.reload(); }, 600);
          return;
        }
        AS.profiles.set(name, ck.checked);
      });
    });
    var na = util.$('#sel-nocoinAction', root);
    if (na) na.addEventListener('change', function () { AS.profiles.set('nocoinAction', na.value); });
    var cr = util.$('#in-calibRegionMB', root);
    if (cr) cr.addEventListener('change', function () { AS.profiles.set('calibRegionMB', util.clamp(parseInt(cr.value, 10) || 96, 16, 320)); });

    /* ---------- cidade ---------- */
    var selCity = util.$('#sel-city', root);
    var hint = util.$('#city-hint', root);
    function updateHint() {
      var id = selCity.value;
      var c = (man.cities || {})[id] || {};
      hint.textContent = c.status === 'present'
        ? 'Pronto no repo. "Trocar" recarrega com esta cidade.'
        : 'Baixe com: <code>node tools/fetch-build.mjs --city ' + id + '</code> (recipe no build-manifest.json) e recarregue.';
    }
    selCity.addEventListener('change', updateHint);
    updateHint();
    util.$('#btn-city', root).addEventListener('click', function () {
      AS.profiles.set('city', selCity.value);
      AS.loader.setCity(selCity.value);
    });

    /* ---------- dados ---------- */
    util.$('#btn-export', root).addEventListener('click', function () {
      util.download('astasurf-config.json', AS.profiles.exportJSON());
    });
    var fi = util.$('#file-import', root);
    util.$('#btn-import', root).addEventListener('click', function () { fi.click(); });
    fi.addEventListener('change', function () {
      var f = fi.files && fi.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try { AS.profiles.importJSON(String(r.result)); util.toast('Config importada — recarregando'); setTimeout(function () { location.reload(); }, 700); }
        catch (e) { util.toast('Import falhou: ' + e.message); }
      };
      r.readAsText(f);
    });
    util.$('#btn-stats', root).addEventListener('click', function () {
      util.download('astasurf-medicoes.json', AS.hud.exportStats());
    });
    util.$('#btn-cache', root).addEventListener('click', function () { clearCaches(); });
    util.$('#btn-reset', root).addEventListener('click', function () {
      util.storage.del('astasurf.config.v1');
      util.toast('Config resetada — recarregando');
      setTimeout(function () { location.reload(); }, 600);
    });

    /* ---------- about + status ---------- */
    var about = util.$('#about', root);
    about.innerHTML =
      'Build: <b>' + (cur.label || cfg.city) + '</b> · Subway Surfers <b>' + (cur.productVersion || '?') + '</b> · Unity <b>' + (cur.unity || '?') + '</b><br>' +
      'Kiloo Games / SYBO — build web oficial, arquivos originais intactos em <code>public/build/</code> (hashes em <code>build-manifest.json</code>).<br>' +
      'Camada de mod (nosso código): loader, HUD, perfis, input, No Coin. Nada dentro do .wasm/.data foi editado.';
    refreshNocoinStatus();
    AS.bus.on('nocoin:trigger', function () { setTimeout(refreshNocoinStatus, 50); });

    function refreshNocoinStatus() {
      var st = AS.nocoin.status();
      var node = util.$('#nocoin-status', root);
      if (!node) return;
      node.innerHTML =
        'memória wasm: <b>' + (st.memoryAvailable ? util.fmtBytes(st.memoryBytes) : 'indisponível') + '</b> · ' +
        'coinAddr: <b>' + (st.coinAddr != null ? '0x' + st.coinAddr.toString(16) : 'não calibrado') + '</b> · ' +
        'bridge visto: <b>' + (st.bridgeSeen ? 'sim' : 'não') + '</b> · triggers: <b>' + st.triggers + '</b>';
      var ci = util.$('#cur-internal', root);
      if (ci) ci.textContent = AS.loader.timings.lastInternal || (AS.loader.canvas ? AS.loader.canvas.width + 'x' + AS.loader.canvas.height : '?');
    }
    setTimeout(refreshNocoinStatus, 300);
  }

  function clearCaches() {
    var tasks = [];
    if (window.caches && caches.keys) {
      tasks.push(caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      }));
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      tasks.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }));
    }
    if (indexedDB.databases) {
      tasks.push(indexedDB.databases().then(function (dbs) {
        return Promise.all(dbs.filter(function (d) { return /unity/i.test(d.name); })
          .map(function (d) { return new Promise(function (res) { var r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = res; }); }));
      }));
    }
    Promise.all(tasks).then(function () {
      util.toast('Cache limpo (SW + UnityCache). Recarregue.');
    }).catch(function (e) { util.toast('Falha ao limpar: ' + e.message); });
  }
})();