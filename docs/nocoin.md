# Modo No Coin — arquitetura e calibração

> Regra do projeto: **build 100% original, sem edição binária.** Não existe API JS
> pública no build da Kiloo para "moeda coletada" ou "game over" (verificado por
> grep no `SanFrancisco.wasm.framework.unityweb`: as únicas pontes JS visíveis são
> `PokiSDK.*`, `initPokiBridge`, `window.commercialBreak/rewardedBreak` e os hooks
> Emscripten `FS/IDBFS/JSEvents`). Então o No Coin foi construído sobre as **duas
> superfícies legítimas** que o runtime expõe:

## 1. As duas fontes de detecção

### Fonte A — Bridge `PokiSDK.customEvent` (calibração zero, se o jogo emitir)

O framework chama `PokiSDK.customEvent(noun, verb, json)` em eventos internos do jogo.
Nosso stub clean-room (`public/js/bridge.js`) loga tudo e o jogo passa a nos chamar.
Em ⚙ → No Coin → **Calibrar → "Log de eventos (bridge)"** você vê os eventos ao vivo
durante o gameplay. Se algum evento carregar moeda (ex. `coin` em noun/verb/json),
salve uma regex (ex. `coin`) e o No Coin dispara **sem tocar em memória**.

> Status honesto: se a Kiloo não emite evento de moeda por esse canal (provável — o
> canal é de telemetria/ads), a Fonte A fica inerte e a Fonte B assume.

### Fonte B — Memória wasm (calibração única, funciona sempre)

O runtime expõe a memória linear do jogo de duas formas (usamos as duas, com fallback):

1. `Module.wasmMemory` — o framework faz `Module["wasmMemory"] = new WebAssembly.Memory(...)`,
   e nosso `params.onsuccess(Module)` recebe o Module real;
2. hook no construtor `WebAssembly.Memory` instalado **antes** do instantiate
   (captura memórias com `initial > 64` páginas, ignorando o probe de 1 página do loader).

Com `memory.buffer` temos leitura/escrita total do heap (int32 little-endian). O
contador de moedas é um int32 que incrementa no pickup.

## 2. Calibração do contador de moedas (2 minutos, no aparelho)

1. Jogue normalmente (run ativa).
2. ⚙ → **Modo No Coin → Calibrar No Coin… → "Calibrar MOEDA"**.
3. Clique **1. Iniciar snapshot** (copia a região de memória — padrão 96 MB, ajustável).
4. **Colete 1+ moedas** no jogo.
5. Clique **2. Marcar** — o diff roda em chunks de 4M int32 (a UI não trava) e lista
   candidatos com delta +1/+2.
6. Toque no candidato que bate com suas coletas (o contador sobe 1 por moeda; se
   coletou 2 e o valor subiu 2, o delta aparece na lista). **Salvar** grava
   `coinAddr` no perfil (localStorage).

A partir daí, com **No Coin ativo**:

- ação **`freeze`** (padrão): quando o valor incrementa na run, escrevemos o valor
  anterior de volta → a moeda "pega" visualmente mas **não acumula** (o mod "No Coin"
  literal da comunidade);
- ação **`endrun`**: requer o endereço de "fim de run" (abaixo) — sem ele, cai no
  freeze com aviso.

## 3. Ação "encerrar a run ao tocar moeda" (endrun)

Com memória R/W, o caminho é achar o endereço que o jogo liga quando a run termina.
Ferramenta embutida (experimental): **Calibrar → "Calibrar FIM DE RUN"**:

1. Snapshot antes → jogue até sofrer **uma batida natural** → marque quando o
   game-over aparecer.
2. A lista de endereços que mudaram é apresentada (sem como saber qual é "o" flag —
   é experimentação assistida).
3. Salve um candidato como `crashAddr` e teste com No Coin em `endrun`: ao coletar
   moeda, escrevemos no endereço e a run deve encerrar na hora.

> Honestidade: em build não modificado, "moeda → game over" exige esse passo de
> descoberta; não há atalho mágico que respeite a regra "nenhum arquivo proprietário
> editado". A infraestrutura (captura, vigília, ação, registro de triggers) está
> pronta e testável; falta só o endereço, que é específico do build/cidade.

## 4. Status e diagnóstico

⚙ → No Coin mostra ao vivo: memória wasm disponível (tamanho), `coinAddr`,
`crashAddr`, matcher de bridge, se o bridge já emitiu eventos e o contador de
triggers. O JSON exportado de medições (`astasurf-medicoes.json`) inclui o mesmo
estado (`nocoin.status()`).

## 5. O que vem depois (fase 2 — não bloqueia a entrega)

- **1v1 na mesma seed**: o build é determinístico por seed? (a investigar no runtime
  via memória); senão, relay de inputs + mesma cidade/seed configurada.
- **Multiplayer relay** (`multiplayer-server.mjs`, Node + `ws`, salas de 6 caracteres
  — padrão conhecido da comunidade, relay não autoritativo).
- Mapas de treino oficiais (`only1rowObs`, `only3rows`…): troca de arquivo de dados
  (JSON), já suportada pelo `tools/fetch-build.mjs` — é o caminho que o próprio
  release da Kiloo usa.