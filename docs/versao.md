# Proveniência do build — `docs/versao.md`

> Regra de ouro do repo: **nenhum arquivo proprietário foi editado.** Os binários
> oficiais da Kiloo/SYBO vivem intactos em `public/build/` (marcados `binary` no
> `.gitattributes`, intocáveis por normalização de texto do git). Toda modificação
> do astasurf vive na camada JS/CSS (`public/js/`, `public/css/`, `public/sw.js`).
> A integridade é verificável a qualquer momento com `node tools/hash-check.mjs`.

## 1. Versão pedida vs. versão entregue

| | |
|---|---|
| **Pedida** | Subway Surfers **1.99.0**, build de navegador, "pura e real" |
| **Entregue** | Subway Surfers **1.94.0** — build web standalone oficial (Kiloo Games), cidade **San Francisco**, **Unity 2019.4.18f1** |
| **Motivo do desvio** | **Não existe build web público com `productVersion: 1.99.0`.** |

### O que é o "1.99.0"

A numeração `1.99.0` existe, mas é do **APK mobile** (Android, upload em
08/fev/2019, ~85 MB, era do World Tour *Venice* — listagens de APK mirror, ex.
apk.cafe; e vídeos de "MOD APK 1.99.0" no YouTube). A linha de **builds web
standalone** da Kiloo (a mesma usada pelos portais igroutka/4399/Poki e pelos
sites da comunidade) parou em **`productVersion: 1.94.0`** — todos os espelhos
auditados no GitHub concordam (ver §3). Não há APK→web: os assets do APK são
nativos (IL2CPP/Mono Android), não o bundle `UnityWebGL`.

Portanto, seguindo o plano da missão (§3): foi entregue **o build web mais
próximo da numeração** — `1.94.0`, sem troca silenciosa de versão (este documento
é o registro do desvio). A engine do build entregue é exatamente a citada na
pesquisa da missão: **Unity 2019.4.18f1**.

## 2. O que foi entregue (arquivos oficiais, intactos)

Cidade padrão: **San Francisco** (`public/build/sanfrancisco/`).

| Arquivo | Tamanho (B) | SHA-256 |
|---|---:|---|
| `Build/SanFrancisco.json` (manifest do build) | 673 | `b2c2f9b5f3f2f6f3e0536d5eae3393d7bf37ed8c4af267820e472083fef19f2a` |
| `Build/SanFrancisco.data.unityweb` | 27.979.216 | `f76c327c4d0c76aabeddc4ad28b4a73d32a9682ccc17ceec7c087a2e23840fc2` |
| `Build/SanFrancisco.wasm.code.unityweb` | 25.765.359 | `7acb0ed25fa83d2542d73535381a93f3328d61fab037d10567bcab129c385142` |
| `Build/SanFrancisco.wasm.framework.unityweb` | 521.663 | `8c580b1026299b5d255150f456e747dfda4c62d77fd24f56dae1feb357502522` |
| `UnityLoader.2019.2.js` (loader oficial do portal) | 237.683 | `0b76f0b4ff9b9219a78b251acd18de8ccfbad72eda1911b890188b926913d402` |
| `4399.js` (ambiente do portal — mantido íntegro, não carregado) | 878.816 | `25f9532ecc9435b3757ed86b54dba2c808637fe9db6f1e8c1dd0beecfbadfba8` |
| `unity.js` (wrapper do portal — mantido, não carregado) | 45.493 | `fb8ed462d34b50c4cc24d3e728dbd5ad6315c94144d5933491503333e911840a` |
| `master-loader.js` (mantido, não carregado) | 1.040 | `738e97388b803b75681a89a98a024b6f08ccfc91dff8b7cec01b505223ac4d22` |
| `poki-sdk.js` / `poki-sdk-core.js` (mantidos, **não carregados** — substituídos por stub clean-room) | 5.595 / 238.826 | `f5ac96b75421700c91f8dbc293c7d0f4726c41ebc24e60e143135b00aaffb5ec` / `93d31e47085a50804e4adfbd32755843423face0a74b862705b35537aaa343b0` |
| `prebid4.12.0.js` (stub 0 B do portal original) | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `index.html` (página do portal original — referência, não usada) | 26.629 | `3f30264948133171aaa4c1aa8704580922992bc16028c66fad05cde33776856a` |

Metadados declarados pelo próprio `Build/SanFrancisco.json` (não editado):

```json
{
  "companyName": "Kiloo Games",
  "productName": "Subway Surfers",
  "productVersion": "1.94.0",
  "TOTAL_MEMORY": 369098752,
  "graphicsAPI": ["WebGL 2.0", "WebGL 1.0"],
  "multithreading": false,
  "unityVersion": "2019.4.18f1"
}
```

Validações feitas no download (2026-12-03 06:12 UTC):

- magic bytes: `data` = `556e6974` ("UnityWeb…"), `wasm.code` = `0061736d` (WASM v1),
  `framework` = `0a766172` ("\nvar Uni…") — payloads **raw, sem gzip**, como auditado;
- `node tools/hash-check.mjs` → 14 verificações, 0 falhas (tamanho + sha256 + magic + json).

## 3. Cadeia de proveniência (4 fontes independentes)

1. **Download**: tarball de `noxyqtn/krokznocoinProject2@master` via
   `api.github.com/repos/noxyqtn/krokznocoinProject2/tarball/master` (2026-12-03).
   Repo público que hospeda o build SF standalone completo + wrapper de portal.
2. **Espelho cruzado #1**: `bubbls/subwaysurfersmerge` — blobs
   `san-francisco/SanFrancisco.data.unityweb` (git-blob `bd50c520…`) e
   `.wasm.code.unityweb` (`9cc32e1f…`) baixados via API e comparados:
   **SHA-256 idênticos** aos nossos (`f76c327c…` / `7acb0ed2…`).
3. **Espelho cruzado #2**: `hypackellite1/hypackellite1.github.io` —
   `files/load/subwaysurfers/Build/` com os **mesmos tamanhos** de arquivo
   (27.979.216 / 25.765.359 / 521.663) e o mesmo `SanFrancisco.json`.
4. **Auditoria independente**: `Prabhudev5061/Subway-Surfers-Linux`
   (`Documentation/SanFrancisco/ARCHITECTURE.md`) registra os **mesmos 3 SHA-256**
   da família SF, descritos como *"extracted unmodified"* do
   `SubwaySurfers-x86-64.AppImage`
   (sha256 `84a81c0c76abd5e58d31f94e1e9b1a5f823bf482f73db6e2fe63d5a27d37fc35`).
   O `UnityLoader.2019.2.js` (237.683 B, sha256 `0b76f0b4…`) também confere com o
   hash documentado na `CITY_COMPATIBILITY_MATRIX.md` do mesmo repo.

Família dos builds: standalone web da Kiloo distribuída via portais
(`m.igroutka.ru`, 4399.com, Poki) — as mesmas capturas usadas pelos sites da
comunidade (Ashuni/Morrow/RankedSurfers etc. fazem wrapper dessas capturas).

## 4. Desvios e o que NÃO foi entregue (e por quê)

| Item | Decisão | Motivo |
|---|---|---|
| `productVersion 1.99.0` web | **Não existe** | §1 — 1.99.0 é numeração de APK mobile 2019 |
| Fallback `asm.js` (`*.asm.code/memory/framework.unityweb`) | **Não incluído** | O `SanFrancisco.json` as referencia, mas o mirror não as hospeda; todo browser com WebGL (alvo do projeto) suporta WebAssembly. Economia de ~50 MB/cidade. O loader só usa asm.js se `WebAssembly` não existir — nesse caso o jogo falha com erro claro, documentado em `docs/performance.md` |
| `poki-sdk.js`/`poki-sdk-core.js`/`4399.js`/`unity.js`/`master-loader.js` | Mantidos **intactos** em `public/build/sanfrancisco/`, mas **não carregados** | São dependências de portal (ads/tracking). O jogo só chama `PokiSDK.*` + `window.commercialBreak/rewardedBreak`, que nossa stub clean-room (`public/js/bridge.js`) implementa como no-op + bus de eventos. Zero conexão com terceiros em runtime |
| JSONs de treino (`only1rowObs`, `only3rows`…) | Não incluídos nesta entrega | Existem nos espelhos (ex. `tavvkkj/therealoness-builds-1`) e são **troca de arquivo de dados** (o caminho oficial de "mapas de treino"); a tool `tools/fetch-build.mjs` já baixa qualquer cidade/variante. Adicionar = 1 comando + 1 linha no manifest |
| Demais cidades (Beijing, Zurich, Paris, … 19 no total) | Recipes prontos no `build-manifest.json` | Entrega inicial = 1 cidade (padrão SF) + seletor/tool prontos, como combinado ("o usuário escolhe a versão/mapa depois") |

## 5. Como reproduzir a aquisição

```bash
# build padrão (já commitado — estes comandos são para reproduzir/auditar):
curl -L -o /tmp/sf.tgz https://api.github.com/repos/noxyqtn/krokznocoinProject2/tarball/master
tar xzf /tmp/sf.tgz   # Build/SanFrancisco.* + UnityLoader.2019.2.js + wrapper do portal

# validar integridade no repo:
node tools/hash-check.mjs

# qualquer outra cidade (ex.: Beijing) — baixa, valida e atualiza o manifest:
node tools/fetch-build.mjs --city beijing
node tools/precompress.mjs --dir public/build
```

## 6. Nota legal (sem pânico, com honesty)

- *Subway Surfers* é marca e obra da **SYBO Games ApS / Kiloo Games**. Este repo é
  um projeto de fã, **sem afiliação, sem monetização**, que hospeda os binários
  originais **íntegros** apenas porque a comunidade (Ashuni, Morrow, RankedSurfers,
  YellowSuit, 4399, Poki et al.) já os distribui abertamente nesses mesmos termos.
- Risco assumido e documentado: o portal `bilelsbs.com` foi derrubado pela SYBO
  ~1 mês após o lançamento (pesquisa da missão). Mitigações possíveis: manter os
  originais **separados** da nossa camada (já é o caso — `public/build/` vs
  `public/js/`), proveniência rastreável (este doc), e remoção imediata em caso de
  DMCA (basta apagar `public/build/` + a release; a camada de mod permanece).
- Nada aqui é um "crack": não há bypass de pagamento, não há remoção de DRM, o jogo
  é o build web **oficial gratuito** da Kiloo, sem edição binária.
## 7. Patch em tempo de entrega: `_JS_Eval_OpenURL` (anti-saída do site)

O framework oficial (`SanFrancisco.wasm.framework.unityweb`, JS não-ofuscado de 521 KB)
expõe a utility `_JS_Eval_OpenURL(ptr)` — `location.href = <url enviada pelo C# do jogo>`.
Certos fluxos do jogo usam isso para **navegar para fora do nosso site** (redirecionamento
observado em celular real, Chrome/Android 158).

**O que fazemos** (regra "puro e real" preservada):

- O arquivo original em `public/build/sanfrancisco/Build/` **não é tocado** — continua
  byte a byte oficial, e `node tools/hash-check.mjs` passa normalmente.
- O **service worker** (`public/sw.js`) aplica um patch de ~70 bytes **somente na resposta
  HTTP**: a função passa a logar `[astasurf] OpenURL bloqueado: <url>` em vez de navegar.
  Funciona nos dois caminhos (sidecar Brotli e fallback de rede).
- Segunda camada: **Navigation API** no `index.html` bloqueia qualquer navegação
  cross-origin (Chromium 107+), pegando até tentativas via `eval`.
- Nada de iframe/sandbox: o jogo roda same-origin, com IndexedDB/UnityCache intactos.

**Por que é aceitável**: a modificação não recompila nem altera o jogo (é uma utility de
navegação do glue, não gameplay); os binários oficiais permanecem íntegros e verificáveis;
a mudança é mínima, documentada aqui, e reversível (desligue o SW e o comportamento
original volta). Sem ela, o requisito "tem que ser no NOSSO site" é violado pelo próprio jogo.

**Limitação honesta**: navegadores sem Service Worker ou sem DecompressionStream('br')
recebem o framework sem patch (aí só a Navigation API segura, se o navegador a suportar).
