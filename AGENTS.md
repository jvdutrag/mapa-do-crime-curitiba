# AGENTS.MD

Interactive map of criminal incidents in Curitiba/PR. Vite + React 19 + TypeScript + MapLibre GL v6, with OpenFreeMap basemaps (no API key). UI text, comments and the README are in Portuguese (pt-BR). Keep it that way.

## Commands

```bash
npm run dev       # Vite dev server
npm run build     # tsc -b (type check) && vite build
npm run lint      # oxlint (config: .oxlintrc.json)
npm run preview   # serve dist/
```

There is no test runner. Use `npm run build` for type checking. tsconfig has `noUnusedLocals`/`noUnusedParameters`, `verbatimModuleSyntax` (use `import type`), and `erasableSyntaxOnly` (no enums, namespaces or parameter properties).

## Data model: natureza vs. categoria

- `rawType` (natureza) and `rawSubtype` (subcategoria) are the exact strings from the source data.
- `category` is the fixed display grouping (`CrimeCategoryId`, labels and colors in `src/config/crimeCategories.ts`). Each source translates its own natureza into that id, in the same `{ natureza, categoria }` shape: Guarda Municipal in `src/lib/mapeamentoGmc.ts`, CAPE/SESP in `src/lib/mapeamentoSesp.ts` (the 67 exact Natureza texts of the BI, all mapped). An entry is either `"Natureza"` (every subcategoria) or `"Natureza › Subcategoria"` (only that one; it wins over the whole-natureza rule). Use the subcategoria form to split a mixed natureza (e.g. `ZELADORIA URBANA › Furto Fiação Elétrica` is furto, the rest of zeladoria is not a crime). `categorize(natureza, subcategoria, fonte)` picks the table; omitted `fonte` is `gm`. Matching goes through `normalizeRawType` in `src/lib/classify.ts`, which ignores case, accents, extra whitespace and trailing punctuation.
- The map shows only crimes and contravenções (user decision, 08/12/2026). Every SESP natureza is a crime or contravenção. Other Guarda Municipal calls (trânsito, apoio, abordagem, ronda, zeladoria, defesa civil and the like) stay out.
- **Classification happens at build time**, in the import scripts, which imports `crimeCategories.ts` and `classify.ts` directly (that is why those two files and `types/crime.ts` use explicit `.ts` import extensions: keep them dependency-free and Node-compatible). After changing the mapping, rerun either importer (`npm run importar-gmc -- <csv>` or `npm run importar-sesp -- --arquivo <extract>`): both regenerate `public/data/` from the whole base. Records without a category never reach the browser. The scripts print them; `data/relatorio-gmc.json` lists them under `app.naturezasForaDoMapa` and `data/relatorio-sesp.json` under `naturezasForaDoMapa`, split by subcategoria when part of the natureza is shown. In dev, `loadSummary` also logs them to the console.
- `offByDefault` starts a category unchecked in the filter ("Todos" still turns it on) and `note` shows a short caveat under its label. Estelionato e extorsão uses both (user decision, 08/12/2026): it is mostly SESP estelionato, the most registered natureza in the city, and for remote scams the BOU bairro tends to be where the victim was.
- To add a category, update both the `CrimeCategoryId` union in `src/types/crime.ts` and `CRIME_CATEGORIES`, then regenerate the data. Mapping the same natureza in two categories logs a warning. If the data was generated with a different category list, the loader warns and drops unknown categories.

## Data flow

The normalization script writes the app files (format and rationale in `scripts/lib/dadosApp.ts`). They are committed to git, with one record per line so a new export yields small diffs:

| File                                      | Loaded                             | Content                                                                                                                                                                                     |
| ----------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/data/resumo.json`                 | at startup                         | sparse counts `[year, category, n, ...]` per segment (`trechos`, prefixed by length in m) and per bairro (`bairros`, with `viasKm` and `bbox`), overall `totais`, hidden counts (`ocultas`) |
| `public/data/trechos.geo.json`            | at startup, by the MapLibre worker | segments with at least one displayed record; props `{ s: segmentId, n: street name }`; lines merged per street and simplified (Douglas-Peucker 1.5 m)                                       |
| `public/data/bairros.geo.json`            | at startup, by the MapLibre worker | bairro polygons; props `{ id, nome }`; shared borders simplified once per arc so neighbors never get gaps                                                                                   |
| `public/data/ocorrencias/<bairroId>/<ano>.json` | on click, one year at a time | records in that bairro and year, positional arrays + string dictionaries. Streetless records use the key `@<bairroId>` (`semRuaId`)                                                  |
| `src/data/arquivos.json`                  | bundled                            | content hash of every file above, appended as `?v=` so caches never serve stale data                                                                                                        |

- Geometry files use `.geo.json`, not `.geojson`: many hosts only compress `application/json`.
- Details are grouped by the **segment's** bairro (the id is `<CODVIA>@<bairroId>`, see `segmentBairroId`), which can differ from the record's bairro for streets on a border. A record with a category and no segment is valid: `segmentId` stays `null` and `logradouro` may be empty. It counts in the city totals and in the bairro color, and its ficha is written under `semRuaId(bairroId)` (`@<bairroId>`) in that bairro's details file. It is not a street, so it is absent from `trechos` and from the street ranking. The bairro panel lists those fichas. Unknown bairro (`bairroId: null`) stays in the city totals only. Every SESP ficha is in this case.
- The accumulated base (all naturezas, both sources) is `data/ocorrencias-normalizadas.json` (gitignored). `fonte: 'sesp'` marks CAPE fichas; absent or `gm` is the Guarda. Later publications of either source append to it; the app files are regenerated from the union. Do not delete it between updates.

`src/data/loadCrimes.ts` is the **only** data entry point: `loadSummary`, `bairroYears` + `loadBairroYear` (cached per session) and `dataUrl`. `hooks/useBairroCrimes.ts` feeds the detail panels progressively: only the filtered year, or newest year first and older ones after (`status: 'partial'` meanwhile). Per-year files keep the first click light now that SESP fills the bairro files (Centro is ~1 MB per year). Bump `FORMAT_VERSION` there and `VERSAO` in `dadosApp.ts` together when the format changes.

`App.tsx` owns all state: the summary, visible categories, selected year and selected segments. `lib/intensity.ts` turns the summary + filter into an intensity in [0, 1] per segment and per bairro: rate = occurrences / km (segments get `RATE_SMOOTHING_KM` added to their length so tiny segments don't dominate; bairros use `viasKm`), then the **percentile** of that rate among items with any occurrence in the current filter. The scale therefore adapts to sparse filters (e.g. homicídio only).

## Guarda Municipal import (`scripts/importar-gmc.ts`)

The real source is the open dataset SiGesGuarda (Guarda Municipal CSV), published by the Prefeitura Municipal de Curitiba: https://dadosabertos.curitiba.pr.gov.br/conjuntodado/detalhe/?chave=b16ead9d-835e-41e8-a4d7-dcc4f2b4b627. The extract in use is `2026-12-01_sigesguarda_-_Base_de_Dados.csv`. It has no coordinates, only `LOGRADOURO_NOME` + `ATENDIMENTO_BAIRRO_NOME`. It does not include Polícia Militar or Polícia Civil incidents; those come from the CAPE/SESP import below, without street. `npm run importar-gmc -- <csv>` matches each new row to an IPPUC street segment (street `CODVIA` × bairro, so only the part of the street inside that bairro), and writes the app files described under Data flow. Unmatched rows are kept with `segmentId: null` and listed in `data/relatorio-gmc.json`.

The Prefeitura republishes the whole CSV (the 2027-01-01 file contains the 2026-12-01 history plus December). The run keeps rows already in `data/ocorrencias-normalizadas.json` (same content fingerprint: stable ficha columns, not the CSV line number), matches only new rows, retries rows that still have `segmentId: null`, and keeps rows missing from the new file. `public/data/` is regenerated from that union. `--substituir` rebuilds the Guarda fichas from the CSV alone and keeps the SESP fichas. If no row overlaps the base, the script exits without writing; `--sem-sobreposicao` appends anyway. Name the file `YYYY-MM-DD_….csv` or pass `--publicado YYYY-MM-DD`. Review lists in the report cover the new rows only. Details in the README section "Atualizar os dados". Stamp the 2026-12-01 CSV once before the January file, so that import only appends. The whole `data/` directory (base, raw extracts, IPPUC, report) stays out of git (`/data/` in `.gitignore`; `src/data/` is committed).

- IPPUC loading, manual alias segments and app regeneration live in `scripts/lib/vias.ts` (`carregarVias`, `gerarDadosDoApp`), shared by both importers. Both download the IPPUC shapefiles if missing.
- IPPUC shapefiles are auto-downloaded to `data/ippuc/` (gitignored). They are SIRGAS 2000 / UTM 22S and Windows-1252 despite the `.cpg`.
- Only `NATUREZA1_*` is used; rows whose natureza 1 is defesa civil are dropped.
- Source duplicates are dropped only with high confidence: every column equal except `OCORRENCIA_CODIGO`/`NUMERO_PROTOCOLO_156` (or the full row when the hour is 00:00:00). `OCORRENCIA_CODIGO` is not unique in the source; distinct rows sharing it get a `-2` suffix in `id`.
- Matching runs in tiers, most to least reliable: manual alias (`scripts/aliases-logradouros.json`, logradouro → CODVIA or IPPUC name) → exact name in the bairro (current name before `NMVIA_ANT`) → phonetic → same street in a neighboring bairro (current names only) → fuzzy within the bairro (single candidate only, never for place names like ciclovia/condomínio). The less reliable matches are listed under `casamentosParaRevisar` in the report.
- Name normalization lives in `scripts/lib/nomes.ts` (abbreviations, titles, number words, phonetic key, bairro aliases). Fix unmatched names there or in the alias file, not in the app.
- Em `scripts/aliases-logradouros.json`, use `Logradouro@Bairro` quando a via depender do bairro da ocorrência. Essa entrada tem prioridade sobre o apelido geral do logradouro.
- Use `{"somenteBairro": "justificativa"}` em uma entrada por bairro para encerrar a revisão de um endereço incorreto cuja rua é desconhecida. O relatório inclui o grupo em `revisadosSomenteBairro` e no total sem trecho. As fichas conservam o logradouro original, o bairro informado e `segmentId: null`.
- Para um erro confirmado no bairro de origem, `{"trechoConfirmado": "N723C@sao-braz"}` aponta para um trecho específico do IPPUC. A ocorrência conserva o bairro da fonte e o relatório identifica o bairro do trecho em `bairroDaVia`. Só `trechoConfirmado` aceita um bairro fora do IPPUC na chave (ex.: `Rua X@Campo Pequeno`, de Colombo).
- Para um percurso confirmado dentro de um bairro, `{"viasJuntas": ["CODVIA1", "CODVIA2"]}` reúne as duas geometrias em um só trecho. Para uma rua ausente do cadastro, `{"tracadoAproximado": [[longitude, latitude], ...]}` liga, em ordem, pontos de referência em WGS84. Divida o traçado na divisa oficial antes de cadastrar cada parte em seu bairro.
- Scripts run with Node's native type stripping and are type-checked by `tsconfig.node.json`.

### Estado em 08/12/2026

Revisão feita com o usuário, em rodadas, sobre a base de 244.696 ocorrências. O handoff desse trabalho foi removido; o registro fica aqui e no README.

- Locais com 10 ou mais registros: o usuário informou o endereço ou confirmou o palpite do IPPUC.
- Abaixo disso: o usuário autorizou o agente a decidir e a perguntar só quando o lugar não dava para distinguir. Esses casamentos estão em `casamentosParaRevisar`.
- Casamentos mais fracos, deixados explícitos: Rio Norte Belém (São Lourenço) → R. Cecília Meireles; Prof. Regina Celia Marinoni → R. Profa. Regina Casagrande Marinoni; Santa Efigênia III → R. Prof. Guilherme Butler (endereço do Santa Efigênia II); Parque dos Cedros II → R. João Gbur (um anúncio).

|                                   | Antes           | Depois           |
| --------------------------------- | --------------- | ---------------- |
| Com trecho                        | 238.703 (97,6%) | 242.888 (99,26%) |
| Sem trecho                        | 5.993           | 1.808            |
| `logradouro-nao-encontrado`       | 4.062           | 433              |
| `rua-fora-do-bairro`              | 622             | 83               |
| `bairro-desconhecido`             | 64              | 25               |
| `somente-bairro`                  | —               | 22               |
| `sem-logradouro` (fora de escopo) | 1.245           | 1.245            |

`scripts/aliases-logradouros.json` ficou com 184 entradas: 144 listas de vias, 22 `trechoConfirmado`, 16 `tracadoAproximado`, 1 `viasJuntas`, 1 `somenteBairro`. 4.185 registros saíram de `naoCasados`.

Sem solução: 541 registros em cerca de 229 locais, quase todos com 1 a 4 registros. Condomínios sem endereço público, travessas numeradas ausentes do IPPUC, nomes sem equivalente, ruas que só existem longe do bairro informado e locais fora de Curitiba. Não mova esses casos sem confirmação.

## CAPE/SESP import (`scripts/importar-sesp.ts`)

Source: the public Qlik Sense panel of the CAPE (Centro de Análise, Planejamento e Estatística, SESP-PR), https://www.seguranca.pr.gov.br/CAPE/Estatisticas. Confirmed on 08/12/2026: the unit is the BOU (Boletim de Ocorrência Unificado, Polícia Militar and Polícia Civil), Curitiba has ~1.09 million rows from 01/2020 to 10/2026, consumada and tentada. No street, no coordinates.

- Two tables. `base_natureza_v2_publico` (above). And `base_scol_v2_publico`, Mortes Violentas Intencionais: one row per **victim**, one ficha per victim, id `cape-<ID>-<code>-v<n>` (n = order of `ID da Vítima` within BOU + natureza). Rows `CRIMES VIOLENTOS LETAIS INTENCIONAIS (CVLI)` are an aggregate that repeats each victim and are dropped. MILAE (death by state agent intervention) is stored but has no rule (not a crime per the panel). Age, sex and race stay in the raw extract.
- Access: anonymous Engine API session at `wss://bi2.pr.gov.br/app/7b305a9c-4a32-4746-8af5-d3f93270b4e5` (`scripts/lib/qlik.ts`, Node's native `WebSocket`). Table `base_natureza_v2_publico`, the same as object `BmdvUpE` ("Base de Dados", sheet "Natureza/Ambiente"). Fields are prefixed `(Natureza/Ambiente) `. The script selects Município = CURITIBA and pages a hypercube one year at a time.
- `npm run importar-sesp [-- --anos 2025,2026 | --arquivo data/sesp/<extract>.json.gz]`. Requires the base to exist (run `importar-gmc` first). The raw extract goes to `data/sesp/YYYY-MM-DD_cape-curitiba.json.gz`; report in `data/relatorio-sesp.json`.
- Each extracted year is authoritative: SESP fichas in the base dated in an extracted year and absent from the extraction are removed (counted in the report under `removidas`); years not extracted are kept. Reason (Nota Técnica CAPE 001/2008, user decision 08/12/2026): the statistics are "conjunturais" and a BOU can be reclassified (tentativa de homicídio → homicídio), which changes the ficha id, so keeping absent fichas would double count. A year that comes back empty while the base has fichas for it aborts without writing. The date is the data do fato, not the registration date, so recent years keep changing: re-extract them on each update. The note does not say whether the BOU bairro is the place of the fact or the victim's.
- A BOU has several naturezas and ambientes, so it spans several rows; date, hour and bairro belong to the BOU. One ficha per (ID, Natureza, Tipo Natureza): id `cape-<ID>-<6 hex of natureza|tipo>`, fingerprint `impressaoSesp(id)` (never `impressaoLinha`). Known ids are not re-added; Guarda fichas are untouched. `NATUREZA TENTADA` → `subcategoria: 'tentada'`. Hour only → `HH:00:00`.
- Ambiente is a kind of place (RESIDENCIA, PUBLICO, OUTROS…), not a place: it is not written to `equipamentoUrbano`, only kept in the raw extract and counted in the report.
- Bairro is free text from the BOU, resolved with `bairroKey` and `BAIRRO_ALIASES` (plus the part before ` - `, and HTML entities decoded). A bairro of a neighboring município (`municipioVizinho` / `MUNICIPIO_DO_BAIRRO` in `nomes.ts`: Pinhais, Colombo, São José dos Pinhais…) gets `municipio` on the ficha: kept in the base and report (`foraDeCuritiba`), excluded from every app count (user decision, 08/12/2026). Empty or unknown → `bairroId: null`, city totals only, listed in `semBairroIppuc`. Known SESP ids present in the extraction are rewritten (same position), so a new alias applies when rerunning with `--arquivo`. Do not geocode or invent streets; never use the street matching for this source.
- UI: street segment panel and street ranking state they are Guarda only; the bairro panel labels each ficha's source (`origemChamado: CAPE`).

## Map architecture (`components/CrimeMap.tsx` + `lib/mapLayers.ts`)

- "Heavy traffic" style: each segment (street × bairro) is a line colored by intensity (`HEAT_COLORS` in `config/map.ts`, per theme); bairro polygons give an aggregated fill that fades out by zoom 14.
- Two GeoJSON sources fetched **by URL**, so download and parsing happen in MapLibre's worker: `trechos` (`promoteId: 's'`) and `bairros` (`promoteId: 'id'`). Intensity lives in `feature-state` (`t`). Changing filters or year only calls `applyIntensity` (clears and resets states). It never resends geometry or re-tiles. Items without state are transparent.
- Custom layers are inserted above the basemap's roads and below its labels: before the first symbol layer _after_ the last non-symbol layer (the dark style has labels mixed in with road layers).
- The map is created once. Event handlers are registered once and read current props through refs (`stateRef`, `bairrosRef`, `onSelectRef`), which are synced in `useLayoutEffect`.
- Switching theme calls `setStyle(..., { diff: false })`, which wipes all custom sources, layers and feature states. `addCrimeLayers` runs on every `style.load` and rebuilds everything, states and selection filter included, from `stateRef`. The setters (`applyIntensity`, `setSelection`) must stay no-ops while a source or layer is missing.
- Clicks below `SEGMENT_CLICK_MIN_ZOOM` (13) pick a bairro (focus, see below). From that zoom up they pick the segment nearest the pointer (screen distance, `HIT_PADDING` box), ignoring segments with no occurrence in the filter. A street on a bairro border exists as two overlapping segments; both are selected together. Clicking empty map clears the selection. Hovering shows the street/bairro name.
- **Bairro focus**: clicking a bairro (zoomed out) sets `focusedBairro` in `App`. The camera frames the bairro and a mask (world polygon with the bairro as a hole, `lib/geometry.ts`; ring orientation is forced because MapLibre tells holes by winding) darkens everything else. Inside the focused bairro, streets are clickable at any zoom. Clicking outside it, the chip's ✕, the reset button or Esc (after closing details) exits. The shape comes from `loadBairroShape`, which re-fetches `bairros.geo.json` from the HTTP cache. Like everything else, the mask is rebuilt on `style.load`.
- `SegmentDetails` loads `ocorrencias/<bairro>/<ano>.json` (via `useBairroCrimes`) for the selected segments and lists the records that match the current filter, newest first, 40 at a time. The per-category summary comes from `resumo.json`, so it shows before the details arrive.
- `lib/maplibreWorker.ts` sets the MapLibre worker URL explicitly. Vite's pre-bundling breaks MapLibre v6's default relative worker resolution, so don't remove this import.

## First load

- `vite.config.ts` injects `<link rel="preload" as="fetch" crossorigin="anonymous">` for `resumo.json` (hash from `src/data/arquivos.json`), so it downloads in parallel with the JS. Geometry files are not preloaded: the MapLibre worker fetches them and would not reuse a document preload.
- `SegmentDetails`, `BairroDetails` and `BairroRanking` are `React.lazy` chunks, prefetched on idle after the summary loads. MapLibre and React are separate vendor chunks so app deploys keep them cached.
- Google Fonts load without blocking first paint (`preload` + `onload`, `display=swap`).

## Theming

An inline script in `index.html` sets `data-theme` before first paint, from localStorage key `mdc:theme` or the system preference. `useTheme` reads that value back. Design tokens for light and dark are in `src/styles/tokens.css`. Animations respect `prefers-reduced-motion` through `usePrefersReducedMotion`.
