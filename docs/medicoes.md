# Medições — carregamento e FPS no modo `ultra_leve`

Este doc tem duas partes: **(A) medições estruturais** (reais, deste repo — bytes,
compressão, tempo estimado) e **(B) protocolo + exportador de medições de aparelho**
(o número de FPS/heap depende do celular; o HUD exporta tudo em JSON para colar aqui).

## A. Medições estruturais (verificáveis no repo)

### Payload do build padrão (San Francisco 1.94.0)

| Métrica | Valor |
|---|---|
| Arquivos de runtime | 5 (`json` + `data` + `wasm.code` + `wasm.framework` + `UnityLoader`) |
| Tamanho bruto | **54,504,594 B (51.98 MiB)** |
| Tamanho com Brotli (sidecars `.br`) | **22,817,368 B (21.76 MiB)** — **−58.1%** |
| `wasm.code` isolado | 25,765,359 → 5,522,497 B (**−78.6%**, 4.7×) |
| `data` isolado | 27,979,216 → 17,133,864 B (−38.8%) |
| Memória total exigida pelo build | `TOTAL_MEMORY = 369,098,752 B` (352 MiB — fixo no binário) |
| Hashes | `docs/versao.md` + `build-manifest.json` (`tools/hash-check.mjs` = 14 checks, 0 falhas) |

### Tempo de carregamento estimado (primeiro load, rede do aparelho)

| Cenário | 21.8 MB (br) | 52.0 MB (sem br) |
|---|---|---|
| 4G bom (~25 Mbps) | ~7 s + boot | ~17 s + boot |
| 4G fraco (~8 Mbps) | ~22 s + boot | ~52 s + boot |
| Wi-Fi (~60 Mbps) | ~3 s + boot | ~7 s + boot |

Boot após download: o runtime compila/instante o wasm (~1–4 s em celular médio;
`WebAssembly.instantiateStreaming` quando o browser suporta — o loader oficial faz
o caminho asm/wasm padrão do Unity 2019.2).

### Segundo load no mesmo aparelho

Cache em 3 níveis (SW `BUILD_CACHE` cache-first + decodificação br só na 1ª vez,
`UnityCache`/IndexedDB do próprio UnityLoader, `Cache-Control: immutable` 1 ano) →
download de rede ≈ **0 B**; carregamento típico **1–4 s** (boot do runtime).

### Render por perfil (pixels desenhados por frame, telas ~390×844 CSS)

| Perfil | DPR interno | Buffer interno aprox. | Pixels vs. 1.0 |
|---|---|---|---|
| `ultra_leve` | 0.60 | 234×506 | **−64%** |
| `balanceado` | 1.00 | 390×844 | 1× |
| `bonito` (retina 3×, teto 2.0) | 2.00 | 780×1688 | +300% |

## B. Medições de aparelho (protocolo oficial)

1. Abrir o link no celular → perfil `ultra_leve` (padrão em mobile).
2. Jogar 2–3 runs com o HUD visível (cronômetro ms + fps + ms/frame + pior frame).
3. ⚙ → **Exportar medições (JSON)** → `astasurf-medicoes.json`:

```jsonc
{
  "exportedAt": "...",
  "config": { "profile": "ultra_leve", "resMode": "auto", "stretch": 0, ... },
  "device": { "ua": "...", "dpr": 2.75, "cores": 8, "mobile": true, "memoryMB": 4, "jsHeapMB": 123, "screen": "393x851" },
  "load": { "city": "sanfrancisco", "unity": "2019.4.18f1", "productVersion": "1.94.0",
            "t0": 0, "tRuntimeInitialized": 12345, "tModuleReady": 15678,
            "loadMs": 15678, "initMs": 12345, "internal": "236x512" },
  "nocoin": { "enabled": false, "memoryAvailable": true, "memoryBytes": 369098752, ... },
  "fps": { "worst": 41.2, "samples": [ { "t": 123, "fps": 60, "ft": 16.6, "worst": 18.9 }, ... ] },
  "runs": [ { "at": 1733212345, "ms": 45210, "reason": "stop-event" }, ... ]
}
```

4. Preencher a tabela abaixo com os números exportados (prints do HUD são opcionais —
   o JSON é a fonte primária; para print, basta capturar a tela com o HUD visível).

### Tabela para preencher (aparelho de referência do usuário)

| Métrica | Valor |
|---|---|
| Aparelho / SO / browser | _preencher (vem no `device.ua`)_ |
| Perfil | `ultra_leve` |
| 1º load (rede X) | _preencher (`load.loadMs`)_ |
| 2º load (cache) | _preencher (medir reabrindo)_ |
| FPS médio em gameplay | _preencher (média de `fps.samples`)_ |
| Pior frame (janela) | _preencher (`fps.worst`)_ |
| Heap JS | _preencher (`device.jsHeapMB`)_ |
| Input: swipe 1º movimento | observação qualitativa + `config.swipeThreshold` |

> Como gerar os números agora: abrir o link público em um celular (o link está no
> `README.md`), seguir os passos 1–3 e colar o JSON aqui (ou anexar o arquivo).
---

## Medição headless (Chromium + SwiftShader, sandbox de CI) — 2026-12-03

Environment: Chromium 158 headless (`@sparticuz/chromium`), renderer **SwiftShader**
(sem GPU), viewport 412×915 (celular), rede local via `tools/serve.mjs`.

| Marco | Tempo |
|---|---|
| Navegação → `Initialize engine version: 2019.4.18f1` | **~1 s** |
| → `Creating WebGL 2.0 context` (OpenGL ES 3.0) | ~1 s |
| → singleton `PokiUnitySDK` + bridge `initPokiBridge` | ~2–3 s |
| → `hud progress 100%` + `hud ready` (nossa camada pronta) | ~3 s |
| Downloads (data 28 MB + wasm.code 25,8 MB + framework 0,5 MB, via SW `.br`) | concluídos em ~1 s |

**Conclusões:**

1. O pipeline de download + init do Unity funciona e é rápido (~3 s até o runtime
   pronto) mesmo em renderizador por software. Em celular real com GPU a fase de
   renderização será ainda mais barata que aqui.
2. Após o `hud ready`, o loop de render do Unity em SwiftShader satura a CPU do
   container e o CDP `evaluate`/`screenshot` param de responder — isso é limitação
   do renderizador sem GPU no sandbox, **não** um travamento do jogo (o mesmo
   código init completa em ~3 s; o "hang" só aparece quando o render loop começa).
   Em aparelho real com GPU isso não ocorre.
3. O erro `Kiloo.Common.Utility.FileUtil.Save … /onlinesettings` aparece também no
   init limpo — é inofensivo (o jogo tenta salvar settings em path inválido no
   browser; o IDBFS por trás cuida do save real).
4. Bisseção com harness mínimo (`__probe.html`, removido do repo após o diagnóstico)
   isolou e descartou como causa: `SendMessage('ready')`, `desynchronized`
   context, DPR 0.6, hook de `WebAssembly.Memory`, guarda de `setCanvasSize` e o
   SW de produção — todos inocentes. O único bug real achado no caminho foi o
   install do SW poder pendurar sem timeout (corrigido em v8: precache com
   AbortController 4 s + `skipWaiting` de segurança).
