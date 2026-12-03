# astasurf

**Subway Surfers de verdade no navegador** — build web oficial da Kiloo (Unity WebGL,
intacto) rodando numa camada de mod nossa, otimizada para **celular fraco**: perfil
Ultra Leve (DPR 0.6, antialias off, HUD sem efeitos), transferência Brotli (−58%),
cronômetro em ms, FPS/frame-time ao vivo, teclas na tela, input 0 delay, modo
**No Coin** com calibração de memória embutida e seletor de cidade/mapa.

- **Jogar AGORA (preview público do sandbox):** https://8080-i61064lxt0bhf59mzmtvt.e2b.app
  (abre no celular e jogue; o mesmo app roda em `node tools/serve.mjs` localmente)
- **Link permanente (GitHub Pages):** `https://astaviolet.github.io/astasurf/` —
  o token desta sessão não tem permissão de Pages (403 da API). São **1 minuto de
  ação do dono do repo**: `github.com/astaviolet/astasurf/settings/pages` →
  *Build and deployment* → Source: **Deploy from a branch** → Branch:
  **`arena/2618ea49-astasurf`**, pasta **`/ (root)`** → **Save**. Em ~1–2 min o site
  vai ao ar nesse link (todo o conteúdo já está commitado e íntegro).
- **Espelho dos binários oficiais:** release
  [`web-1.94.0-sanfrancisco`](https://github.com/astaviolet/astasurf/releases/tag/web-1.94.0-sanfrancisco)
  (mesmos arquivos de `public/build/`, hashes idênticos ao manifest).
- **Versão:** Subway Surfers **1.94.0** (build web standalone oficial mais próximo do
  pedido 1.99.0 — a numeração 1.99.0 é do APK mobile de 2019; não existe build web
  público com ela. Desvio documentado em [`docs/versao.md`](docs/versao.md)) ·
  Unity **2019.4.18f1** · cidade padrão **San Francisco**.
- **Proveniência:** hashes SHA-256 de todo arquivo + 4 fontes independentes de
  verificação em [`docs/versao.md`](docs/versao.md). `node tools/hash-check.mjs`
  revalida tudo a qualquer momento.

---

## Rodar local

Requisitos: Node.js ≥ 18 (nenhum npm install — zero dependências).

```bash
git clone https://github.com/astaviolet/astasurf && cd astasurf
node tools/serve.mjs          # http://localhost:8080  (redirect para /public/)
# ou com porta: node tools/serve.mjs 3000
```

O servidor de dev já serve os sidecars **Brotli** com `Content-Encoding: br`
(mesmo transporte que o service worker usa em produção).

Validações:

```bash
node tools/hash-check.mjs     # integridade do build oficial (sha256 + magic + json)
node tools/smoke-test.mjs     # sintaxe JS + manifest ↔ disco + shell + jsons
```

## Como jogar

| Controle | Onde |
|---|---|
| Swipe (pular/rolar/trocar de faixa) | direto na tela — o jogo recebe o toque real (0 latência adicionada) |
| ▲ ◀ ▼ ▶ + SPACE + ESC na tela | teclas do HUD (acendem em tempo real; limiar de swipe ajustável) |
| WASD / setas | desktop (keydown cru, sem debounce) |
| **R** ou botão ↻ | restart instantâneo (tap sintético no game-over; fallback = reload com cache) |
| **H** ou botão HUD | esconder/mostrar HUD |
| ⚙ | configurações completas |

## Como trocar de build/cidade

**Pela UI:** ⚙ → *Cidade/mapa* → escolher → *Trocar* (recarrega). Cidades com status
"baixar (tool)" mostram o comando exato.

**Pela tool** (baixa de espelhos GitHub, valida e atualiza o manifest):

```bash
node tools/fetch-build.mjs --list          # cidades disponíveis no manifest
node tools/fetch-build.mjs --city beijing  # baixa, valida, atualiza manifest
node tools/precompress.mjs --dir public/build   # sidecars .br (reduz 1º load em 58%)
```

A tool resolve as URLs (`dataUrl`, `wasmCodeUrl`, `wasmFrameworkUrl`) a partir do
próprio JSON do build e preserva o layout relativo (inclusive `../shared/`, que vira
`public/build/shared/` compartilhado entre cidades da mesma engine).

## Como adicionar um mapa novo

1. Adicione uma entrada em `public/build-manifest.json` → `cities.<id>` com um
   `recipe` apontando para o espelho (`repo`, `branch`, `json` ou `jsonPattern` —
   exemplos prontos: `tavvkkj/therealoness-builds-{1,2,3}`, `bubbls/subwaysurfersmerge`).
2. `node tools/fetch-build.mjs --city <id>` → `node tools/precompress.mjs` →
   `node tools/hash-check.mjs`.
3. A cidade aparece no seletor. Variantes de treino (`only1rowObs`, `only3rows`…)
   são só outro JSON de dados apontando para outro `.data` — baixe o JSON da variante
   e aponte `cities.<id>.json` para ele (é exatamente como a Kiloo distribui os
   mapas de treino no release oficial).

## Arquitetura da camada de mod

```
┌────────────────────────── public/ (nosso código) ──────────────────────────┐
│ index.html  css/app.css                                                    │
│ js/util.js       helpers + event bus                                       │
│ js/profiles.js   perfis ultra_leve/balanceado/bonito, resolução, stretch,  │
│                  saturação, persistência localStorage + export/import      │
│ js/bridge.js     stub clean-room do PokiSDK (o jogo chama!) + estados da   │
│                  run (início/fim via gameplayStart/Stop, roundStart/End)   │
│ js/loader.js     injeção do build oficial: UnityLoader.instantiate com     │
│                  compatibilityCheck mobile destravado, Module.devicePixel- │
│                  Ratio, webglContextAttributes, setCanvasSize, captura da  │
│                  memória wasm (Module.wasmMemory + hook no construtor)     │
│ js/input.js      swipe no 1º movimento (passive), teclas sintéticas c/      │
│                  keyCode, preventDefault em touchmove/gesture, R/H         │
│ js/hud.js        cronômetro ms, FPS + frame-time, luzes das teclas,        │
│                  progresso, restart, export de medições                    │
│ js/nocoin.js     vigília do contador de moedas (memória/bridge) + ações    │
│ js/calibrate.js  calibração difeencial de memória (chunks, UI não trava)   │
│ js/settings.js   painel completo + limpeza de cache + proveniência         │
│ sw.js            service worker: cache-first do build + sidecars .br       │
│ build-manifest.json  registro de cidades, hashes, recipes, proveniência    │
├────────────────────────── public/build/ (propietário, ÍNTEGRO) ────────────┤
│ sanfrancisco/Build/SanFrancisco.{json,data.unityweb,wasm.code.unityweb,    │
│               wasm.framework.unityweb}   ← arquivos oficiais Kiloo, nunca  │
│ UnityLoader.2019.2.js + wrapper de portal (4399.js, unity.js, poki-*,      │
│               master-loader.js) mantidos intactos, NÃO carregados          │
│ *.br                    ← sidecars Brotli (arquivos novos, separados)      │
└─────────────────────────────────────────────────────────────────────────────┘
tools/  serve.mjs · precompress.mjs · hash-check.mjs · fetch-build.mjs · smoke-test.mjs
docs/   versao.md (proveniência) · performance.md · nocoin.md · medicoes.md
```

Princípios:

1. **Nenhum arquivo proprietário é editado.** Modificação 100% via parâmetros públicos
   do `UnityLoader` (`params.Module`, `onsuccess(Module)`, `setCanvasSize`), CSS e
   service worker. `.gitattributes` marca `public/build/**` como `binary` (o git nem
   encosta nos bytes).
2. **O build nunca é rebaixado duas vezes**: cache-first (SW + UnityCache) +
   `Cache-Control: immutable`.
3. **Honestidade operacional**: cada mecanismo tem status visível (No Coin mostra o
   que está calibrado; limits documentados em `docs/performance.md` §5).

## Modo No Coin

Resumo: detecção por (A) bridge `PokiSDK.customEvent` — calibração zero se o jogo
emitir evento de moeda — e (B) memória wasm (contador de moedas calibrado com a tool
embutida de diff, estilo GameGuardian no navegador). Ação `freeze` (zerar moeda)
funciona assim que o endereço é calibrado; `endrun` (encerrar a run ao tocar moeda)
requer a calibração experimental do endereço de fim de run. Guia passo a passo:
[`docs/nocoin.md`](docs/nocoin.md).

## Celular fraco — o que foi feito

Resumo (detalhes + números reais: [`docs/performance.md`](docs/performance.md)):

- perfil **Ultra Leve** padrão em mobile: DPR interno 0.6 (−64% de pixels),
  antialias off, `desynchronized` on, HUD sem blur/sombra, cronômetro a 20 Hz;
- resolução interna custom (ex. 608×1080) com upscale por CSS + stretch horizontal
  0–100% + saturação via filtro CSS;
- **Brotli**: primeiro load 52 MB → 21.8 MB (−58%; wasm.code −78.6%);
- cache triplo → segundo load ≈ instantâneo;
- input sem delay: touch real do jogo intacto, swipe no primeiro movimento,
  teclas na tela com keydown imediato, desktop sem debounce;
- UI anti-travamento: 1 rAF loop, `contain`, animações só por `transform`,
  diffs de memória em chunks.

## Estrutura do repo

```
index.html               redirect para /public/ (entrada do GitHub Pages)
public/                  app + build oficial (ver diagrama acima)
tools/                   servidor dev, precompress, hash-check, fetch-build, smoke-test
docs/                    versao.md · performance.md · nocoin.md · medicoes.md
.gitattributes           protege os binários do build (binary, sem normalização)
```

## Legal

*Subway Surfers* © **SYBO Games ApS / Kiloo Games**. Projeto de fã, sem afiliação e
sem monetização, que hospeda os binários web oficiais **íntegros** (mesma prática dos
sites da comunidade e dos próprios portais que os distribuem). Proveniência completa,
riscos e mitigação (DMCA-ready: apagar `public/build/` remove todo o conteúdo
proprietário; a camada de mod permanece) em [`docs/versao.md`](docs/versao.md) §6.

## Roadmap (fase 2 — não bloqueia esta entrega)

- [ ] 1v1 na mesma seed (determinismo via memória / relay de inputs)
- [ ] Multiplayer relay (`multiplayer-server.mjs`, Node + `ws`, salas de 6 chars)
- [ ] Mapas de treino oficiais (`only1rowObs`, `only3rows`) via troca de JSON de dados
- [ ] Mais cidades no repo (recipes prontos; 19 mapeadas no manifest)
- [ ] Endereços No Coin pré-calibrados por cidade (requer aparelho de referência)