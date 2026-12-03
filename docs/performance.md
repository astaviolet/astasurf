# Performance — celular fraco, 0 delay, 0 travamento

> Meta da missão: o jogo tem que rodar **liso num celular fraco**. Este doc lista
> tudo que foi feito na camada de mod (nenhum binário foi tocado) e como medir.

## 1. Perfis de performance

Escolha em ⚙ → *Perfil de performance* (no celular, o padrão é **Ultra Leve**
autodetectado; no desktop, *Balanceado*).

| Ajuste | `ultra_leve` (**padrão em qualquer aparelho**) | `balanceado` | `bonito` |
|---|---|---|---|
| DPR interno | **0.6** (teto 0.75) | 1.0 | nativo (teto 2.0) |
| Pixels renderizados vs. 1.0 | **−64%** | −0% | +300% (retina) |
| `antialias` (ctx WebGL) | off | off | on |
| `desynchronized` (baixa latência de apresentação) | on | on | off |
| `powerPreference` | high-performance | high-performance | high-performance |
| Taxa do texto do cronômetro | 20 Hz | 30 Hz | 60 Hz |
| Efeitos no HUD (blur/sombra) | **zero** | leves | completos |
| Service worker Brotli | on | on | on |
| Teclas na tela | on (auto) | on (auto) | on (auto) |

Como o DPR interno é aplicado (sem editar o build):

1. `Module.devicePixelRatio` — o jogo chama `JS_SystemInfo_GetPreferredDevicePixelRatio()`,
   que lê **`Module.devicePixelRatio` primeiro**; definimos via `params.Module` do
   `UnityLoader.instantiate` (o loader só preenche chaves *ausentes* do json).
2. Override de `window.devicePixelRatio` (getter) antes do instantiate — cobre os
   caminhos do framework que leem o valor nativo (ex. `canvasResolutionScaleMode==2`).
3. `Module.setCanvasSize(w, h)` — API pública do runtime; um guarda de 400 ms crava a
   resolução interna alvo (modo *custom*: ex. 608 de largura) caso o Unity redimensione
   sozinho em resize/fullscreen. **Upscale por CSS** (`canvas{width:100%}`) faz o resto —
   exatamente o truque que o Ashuni usa.
4. `webglContextAttributes` montado por nós no `params.Module` (antialias/desynchronized/
   powerPreference) — tem prioridade sobre o json porque o merge do loader ignora chaves
   já definidas.

## 2. Transferência (primeiro load) — números reais

Sidecars **Brotli** gerados por `tools/precompress.mjs` (arquivos `.br` separados;
os originais `.unityweb` nunca são alterados). Em produção o `public/sw.js` baixa o
`.br`, decomprime no aparelho (`DecompressionStream`) e entrega os bytes originais ao
UnityLoader; no dev, `tools/serve.mjs` serve com `Content-Encoding: br`.

| Arquivo (runtime) | Original | Brotli | Δ |
|---|---:|---:|---:|
| `SanFrancisco.data.unityweb` | 27,979,216 | 17,133,864 | −38.8% |
| `SanFrancisco.wasm.code.unityweb` | 25,765,359 | **5,522,497** | **−78.6%** |
| `SanFrancisco.wasm.framework.unityweb` | 521,663 | 76,993 | −85.2% |
| `UnityLoader.2019.2.js` | 237,683 | 83,726 | −64.8% |
| `SanFrancisco.json` | 673 | 288 | −57.2% |
| **Total runtime** | **54,504,594 (52.0 MB)** | **22,817,368 (21.8 MB)** | **−58.1%** |

Tempo estimado de primeiro load (21.8 MB): ~18 s em 10 Mbps (4G congestionado),
~7 s em 25 Mbps, ~3 s em Wi-Fi 50+ Mbps. Sem brotli seriam 52 MB (2× mais).

**Segundo load em diante: ~instantâneo.** Três camadas de cache:
1. `UnityCache` do próprio UnityLoader (IndexedDB) — o loader oficial já cacheia os bundles;
2. `BUILD_CACHE` do nosso service worker (cache-first + decodificação br só na 1ª vez);
3. `Cache-Control: immutable` (1 ano) para `/build/` no Pages/serve — o build nunca é
   rebaixado duas vezes no mesmo aparelho (URLs estáveis + hash no manifest).

⚙ → *Limpar cache* derruba as três (SW + CacheStorage + IndexedDB "unity*").

## 3. Input 0 delay

- **Toque no jogo**: o jogo recebe os eventos **reais** do browser (não repassamos
  sintéticos no caminho principal — zero latência adicionada). O que nós garantimos:
  `touch-action: none` + `user-scalable=no` + `overscroll-behavior: none` (sem scroll,
  sem pinch, sem duplo-toque/300ms delay) e `preventDefault` em `touchmove`/`gesturestart`
  com `{passive:false}` (sem pull-to-refresh).
- **Reconhecimento de swipe** (para acender as teclas do HUD): `pointermove` passivo,
  dispara no **primeiro movimento que cruza o limiar** (padrão 24 px, ajustável 8–96),
  sem debounce, sem esperar `requestAnimationFrame`.
- **Teclas na tela**: `pointerdown` → `keydown` sintético imediato no canvas
  (`keyCode` via `defineProperty`, compatível com o `JSEvents` do Emscripten),
  hold até `pointerup`, multi-touch por `pointerId`, `setPointerCapture`.
- **Desktop**: `keydown` cru em capture, sem debounce; `R` = restart, `H` = HUD.

## 4. Anti-travamento da UI (nossa camada)

- **Um único rAF loop** (FPS + cronômetro + frame-time) — nada de timers por widget;
- textos com `font-variant-numeric: tabular-nums` + `contain: layout paint style`
  (recalculo de layout contido, sem reflow global por frame);
- barra de progresso por `transform: scaleX` (compositor, sem reflow);
- `will-change: transform` só no wrapper do stretch (1 elemento);
- zero `box-shadow`/`backdrop-filter` no HUD em `ultra_leve` (ligados só com
  `.hud-effects` nos perfis superiores);
- listeners passivos onde não há `preventDefault`; os que têm, são escopados no mínimo;
- cronômetro a 20 Hz no ultra_leve (suficiente para ms e 3× mais barato que 60 Hz);
- diff de memória da calibração roda **em chunks de 4M int32 com `setTimeout(0)`**
  (a UI nunca congela durante a calibração).

## 5. Limites honestos (o que NÃO dá para fazer sem editar binário)

- **`TOTAL_MEMORY: 369098752` (352 MiB)** é do build — em celular de 2 GB o browser
  já vem espremido; por isso o modo *custom* de resolução existe (menos pixels = menos
  memória de framebuffer).
- **Cap interno de FPS do engine**: o loop WebGL da Unity 2019.2 segue o vsync/rAF.
  Em tela de 90/120 Hz o jogo já roda nesse rate; não há cap *extra* nosso. Remover
  qualquer cap interno exigiria editar o `.wasm` — proibido pela regra "puro e real".
- **asm.js**: sem fallback (ver `docs/versao.md` §4). Browser sem WebAssembly não roda.
- **iOS Safari**: funciona, mas o `desynchronized` e parte dos atalhos de pointer são
  especificidades Chromium; em iPhone o jogo roda pelo caminho touch padrão.

## 6. Como medir (protocolo)

1. Abra o link no celular (perfil Ultra Leve por padrão).
2. Jogue 2–3 runs. Observe no HUD: **cronômetro ms**, **fps** e **ms por frame**
   (média móvel + pior frame da janela).
3. ⚙ → **Exportar medições (JSON)** → você recebe `astasurf-medicoes.json` com:
   device (UA, DPR, cores, `deviceMemory`, heap JS), timings de load
   (`t0 → tRuntimeInitialized → tModuleReady`, resolução interna final), amostras de
   FPS/frame-time/worst, histórico de runs e status do No Coin.
4. Heap ao vivo: Chrome desktop com USB debugging → `chrome://inspect` → Memory;
   ou no próprio JSON o campo `jsHeapMB` (Chrome/Android expõe `performance.memory`).
5. Rede: DevTools → Network → filtro `unityweb` → verifique `X-astasurf-encoding: br`
   (transferência comprimida) e os tempos por arquivo.

Números estruturais (independentes de aparelho) estão em `docs/medicoes.md`.
## Escada automática de heap (anti-OOM em aparelho fraco) — v9

O build 1.94.0 pede **352 MB de heap wasm de uma vez** (`TOTAL_MEMORY` no json).
Em aparelhos com pouca RAM o Chrome falha com
`RangeError: WebAssembly.Memory(): could not allocate memory`.

Como resolvemos **sem tocar em binário**: o framework oficial lê
`Module["TOTAL_MEMORY"]` e o `UnityLoader` só preenche chaves **AUSENTES** do
json — então a nossa camada pode definir um valor menor em `params.Module`
(com prioridade). É seguro reduzir porque o heap **cresce sob demanda**
(`wasmMemory.grow` + `enlargeMemory` no framework): começar menor só adia a
expansão, que é incremental e cabe onde a reserva única de 352 MB não cabe.

Mecânica (auto-recuperação, sem ação do usuário):

1. 1º load sem override → heap de 352 MB (json).
2. Se estourar OOM: `main.js` grava o próximo degrau em
   `localStorage['astasurf.memLimit.v1']` — **256 MB → 192 MB → 128 MB** — e
   recarrega sozinho com toast explicando.
3. O degrau que funcionar fica **grudento** no aparelho (próximos loads já
   abrem direto nele). Se 128 MB também falhar, mostra orientação final
   (fechar apps / reiniciar).
4. `?mem=<bytes>` força um valor pontual (diagnóstico): ex. `?mem=268435456`.

Validado headless (Chromium+SwiftShader): engine inicializa com 256/192/128 MB;
simulação de OOM no 1º load → recovery automático → engine OK no 2º load com
heap de 256 MB.

> Observação: heap menor não significa jogo mais lento — significa menos
> pressão de memória no aparelho (menos stutter/GC). O jogo expande conforme
> usa, até o teto que o aparelho permitir.
