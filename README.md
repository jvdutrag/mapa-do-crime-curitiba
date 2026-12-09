# Mapa do Crime · Curitiba/PR

**Acesse o mapa: [mapadocrimecuritiba.com](https://mapadocrimecuritiba.com)**

Mapa das ocorrências criminais de Curitiba, com duas fontes:

- **Guarda Municipal de Curitiba**: conjunto [SiGesGuarda](https://dadosabertos.curitiba.pr.gov.br/conjuntodado/detalhe/?chave=b16ead9d-835e-41e8-a4d7-dcc4f2b4b627), nos dados abertos da Prefeitura Municipal de Curitiba (CSV publicado em 01/12/2026). Cada registro fica no trecho da rua que passa pelo bairro informado no chamado. A base não traz coordenada nem número do imóvel.
- **Polícia Militar e Polícia Civil**: [estatísticas da CAPE/SESP-PR](https://www.seguranca.pr.gov.br/CAPE/Estatisticas), o painel público do Centro de Análise, Planejamento e Estatística da Secretaria da Segurança Pública do Paraná. Duas tabelas: as naturezas de cada BOU (Boletim de Ocorrência Unificado), de 2020 a outubro de 2026, e as Mortes Violentas Intencionais, uma ficha por vítima. Não há rua: cada ficha fica só no bairro.

O traçado das ruas (eixos de logradouro) e a divisa dos bairros vêm da [base geográfica do IPPUC](https://ippuc.org.br/geodownloads/geo.htm), o Instituto de Pesquisa e Planejamento Urbano de Curitiba.

As ruas mostram só a Guarda Municipal. A cor e o total de cada bairro somam as duas fontes.

O mapa fica só com crimes ou contravenções. Atendimentos que não são crime saem, como trânsito, alarmes, apoio e defesa civil.

O período preparado vai de dezembro de 2022 a 2026: 244.696 ocorrências, já sem defesa civil. Desse total, 41.862 são crimes ou contravenções e aparecem no mapa. Os outros 202.834 são atendimentos (trânsito, apoio, abordagem, rondas…) e ficam de fora.

## Como ler o mapa

Cada trecho de rua é pintado conforme a quantidade de ocorrências por km, como o "trânsito pesado" dos aplicativos de navegação. A cor compara o trecho com os demais trechos no filtro atual: amarelo fica entre os mais baixos, vermelho-escuro entre os mais altos. Dividir pelo comprimento evita que avenidas longas pareçam piores só por serem longas. Afastado, a cor de cada bairro resume as ruas dele. Clique num bairro para destacá-lo (o resto do mapa escurece; clique fora ou tecle Esc para sair) e numa rua para ver as ocorrências. Dá para filtrar por categoria e por ano.

## Endereços

Nomes sem correspondência no IPPUC foram ligados a um trecho de rua. A lista foi revisada por um humano. Antes, 238.703 registros (97,6%) tinham trecho. Depois, 242.888 (99,26%).

|                               |                   Registros |
| ----------------------------- | --------------------------: |
| Com trecho de rua             |            242.888 (99,26%) |
| Sem trecho                    |                       1.808 |
| Sem nome de rua na fonte      |                       1.245 |
| Só o bairro, rua desconhecida |                          22 |
| Sem solução                   | 541, em cerca de 229 locais |

Locais com 10 ou mais registros tiveram o endereço confirmado. Abaixo disso, o casamento é automático e consta em `casamentosParaRevisar`. Quatro associações mais fracas:

- Rio Norte Belém (São Lourenço) → R. Cecília Meireles
- Prof. Regina Celia Marinoni → R. Profa. Regina Casagrande Marinoni
- Santa Efigênia III → R. Prof. Guilherme Butler (endereço do Santa Efigênia II)
- Parque dos Cedros II → R. João Gbur (um anúncio)

Os 541 sem solução são condomínios sem endereço público, travessas numeradas ausentes do IPPUC, nomes sem equivalente, ruas que só existem longe do bairro informado e locais fora de Curitiba. Quase todos têm de 1 a 4 registros. Permanecem sem trecho.

## Para abrir

```bash
npm install
npm run dev
```

## Para quem vai alterar o código

Vite + React + TypeScript + MapLibre GL. Os basemaps vêm do [OpenFreeMap](https://openfreemap.org): código aberto, sem chave de API e sem limite de visualizações. O contrato de dados, o casamento de ruas e a arquitetura do mapa estão no `AGENTS.md`.

### Estrutura

```
src/
  types/crime.ts            ← contrato de dados (Crime, DataSummary, CrimeCategoryId)
  config/crimeCategories.ts ← categorias fixas da tela (rótulo, grupo, cor)
  lib/mapeamentoGmc.ts      ← natureza da Guarda Municipal → categoria
  lib/mapeamentoSesp.ts     ← natureza da CAPE/SESP → categoria
  lib/classify.ts           ← escolhe a tabela da fonte e classifica (usado no build)
  config/map.ts             ← centro, limites, basemaps, escala de cores, zoom do clique
  data/loadCrimes.ts        ← único ponto de entrada dos dados
  data/arquivos.json        ← hash de cada arquivo de dados (gerado)
  lib/intensity.ts          ← ocorrências por km → percentil → cor
  lib/mapLayers.ts          ← fontes e camadas do MapLibre
  components/               ← CrimeMap, FilterPanel, SegmentDetails, MapControls
  styles/tokens.css         ← design tokens (claro/escuro)
scripts/
  importar-gmc.ts           ← Guarda: liga cada ocorrência a um trecho IPPUC (via × bairro)
  importar-sesp.ts          ← CAPE/SESP: baixa Curitiba do BI (Qlik) e põe cada ficha no bairro
  lib/vias.ts               ← IPPUC e apelidos; regera public/data/ a partir da base inteira
  lib/qlik.ts               ← cliente mínimo do Qlik Engine API (WebSocket)
  lib/dadosApp.ts           ← gera os arquivos do app (resumo, geometria, detalhes)
  lib/simplificar.ts        ← emenda e simplifica linhas; simplifica bairros sem frestas
  aliases-logradouros.json  ← apelidos revistos em 08/12/2026 (184 entradas)
public/data/                ← arquivos gerados, versionados no git
```

### Naturezas × categorias

- **Natureza** (`rawType`) e **subcategoria** (`rawSubtype`): os valores exatos da base.
- **Categoria**: o agrupamento mostrado na tela, definido em `config/crimeCategories.ts` (rótulo e cor). A natureza de cada fonte vira essa categoria numa tabela própria: `lib/mapeamentoGmc.ts` para a Guarda e `lib/mapeamentoSesp.ts` para a SESP. Cada item é `"Natureza"` (todas as subcategorias) ou `"Natureza › Subcategoria"` (só essa, com prioridade). Exemplo: `ZELADORIA URBANA › Furto Fiação Elétrica` conta como furto; o resto da zeladoria fica fora.
- A comparação ignora maiúsculas, acentos, espaços extras e pontuação final (`Seqüestro` = `Sequestro`).
- A classificação roda no build. Depois de mudar o mapeamento, rode um dos importadores de novo: `npm run importar-gmc -- <csv mais recente>` ou `npm run importar-sesp -- --arquivo <extração em data/sesp/>`. Os dois regeram os arquivos do app a partir da base inteira (Guarda + SESP); as fichas já acumuladas entram como estão. O relatório de cada um lista as naturezas fora do mapa.

### Dados

`npm run importar-gmc -- <csv>` lê a base da Guarda Municipal (Sigesguarda), liga cada registro a um trecho e grava em `public/data/`. `npm run importar-sesp` acrescenta a CAPE/SESP e grava os mesmos arquivos. Os tamanhos abaixo são de antes da SESP:

| Arquivo                                                   | Quando carrega            |  Bruto |   gzip | brotli |
| --------------------------------------------------------- | ------------------------- | -----: | -----: | -----: |
| `resumo.json` (contagens trecho/bairro × ano × categoria) | início                    | 300 KB |  69 KB |  59 KB |
| `trechos.geo.json` (4.845 trechos com crime)              | início                    | 1,3 MB | 236 KB | 173 KB |
| `bairros.geo.json` (75 bairros)                           | início                    | 203 KB |  47 KB |  28 KB |
| `ocorrencias/<bairro>/<ano>.json`                         | ao clicar, um ano por vez |        |        |        |

A carga inicial soma cerca de 352 KB com gzip (259 KB com brotli). Com a SESP, `resumo.json` passa a uns 85 KB com gzip; os detalhes vão a cerca de 75 MB no total, divididos por bairro e ano. O clique carrega o ano filtrado, ou o mais recente primeiro (Centro em 2026: 135 KB com gzip), e os anteriores em seguida. Antes, o arquivo único de ocorrências tinha 70 MB. Cada URL leva o hash do conteúdo (`?v=`), então o navegador só baixa de novo o que mudou. Os arquivos têm um registro por linha, para uma nova exportação gerar diffs pequenos no git. A base acumulada, com todas as naturezas e a impressão de cada ficha, fica em `data/ocorrencias-normalizadas.json`, fora do git. É ela que permite acrescentar uma publicação nova sem recasar o histórico. O passo a passo está em [Atualizar os dados](#atualizar-os-dados).

O que não casa fica sem trecho e aparece em `data/relatorio-gmc.json`. Na última execução, os 1.808 sem trecho se dividem assim: `sem-logradouro` 1.245, `logradouro-nao-encontrado` 433, `rua-fora-do-bairro` 83, `bairro-desconhecido` 25, `somente-bairro` 22. Entre os crimes, 578 não têm trecho: entram nos totais e na cor do bairro, ficam fora da lista de ruas e, depois do próximo `npm run importar-gmc`, aparecem no painel do bairro em "Sem rua identificada", junto com todas as fichas da SESP.

### Atualizar os dados

A prefeitura republica o SiGesGuarda inteiro. O arquivo de 01/12/2026 é a carga atual. O de 01/01/2027 traz esse histórico mais dezembro, e os seguintes seguem do mesmo jeito: o arquivo novo inclui tudo o que já entrou, mais o período novo. O script acrescenta as fichas novas e conserva as que já foram casadas.

Grave o CSV com a data da publicação no nome, por exemplo `2027-01-01_sigesguarda.csv`. Se o nome não tiver `AAAA-MM-DD`, passe `--publicado 2027-01-01`.

```bash
npm run importar-gmc -- caminho/2027-01-01_sigesguarda.csv
```

O que acontece:

1. Lê `data/ocorrencias-normalizadas.json`, a base acumulada da carga anterior.
2. Calcula uma impressão de cada linha do CSV (natureza, subcategoria, data, hora, bairro, logradouro e os demais campos da ficha — não o número da linha nem uma coluna nova que a prefeitura venha a acrescentar). Data em `dd/mm/aaaa` ou `aaaa-mm-dd`, hora `00:00` e sinalizadores `Sim`/`1` contam como a mesma ficha.
3. Linha já impressa na base: conserva o id e o trecho. Não passa de novo pelo casamento.
4. Linha nova: casa com o IPPUC e entra no fim da base.
5. Ficha antiga que ainda está sem trecho: tenta de novo, para um apelido novo valer. Trecho já atribuído não é reaberto.
6. Ficha que não veio neste CSV permanece. O arquivo novo não apaga histórico.
7. Regrava `public/data/` a partir da base inteira (contagens, geometria e detalhes). O mapa passa a ter o período novo junto com o anterior.

`naoCasados` e `casamentosParaRevisar` no relatório são só as fichas novas. O histórico já revisado não volta para a fila.

Não apague `data/ocorrencias-normalizadas.json` entre uma publicação e outra. Ele não vai para o git. Sem ele, o próximo CSV seria casado do zero.

A carga que está no mapa foi gerada antes dessa base existir. Antes de importar 01/01/2027, rode o comando uma vez com o CSV de 01/12/2026. Isso grava a base. Com o mesmo arquivo e os mesmos apelidos, o casamento sai igual ao que já está no mapa, e janeiro só acrescenta dezembro. Se o CSV de dezembro não estiver mais em disco, o de 01/01/2027 pode ser a primeira carga: ele casa o histórico inteiro numa passada só.

```bash
npm run importar-gmc -- caminho/2026-12-01_sigesguarda_-_Base_de_Dados.csv
```

`--substituir` descarta as fichas da Guarda na base e normaliza o CSV inteiro. As fichas da SESP ficam. Use quando a prefeitura tiver corrigido fichas antigas e a base tiver de ficar igual ao arquivo, ou quando o script avisar que a base guardada é antiga e ainda não tem impressão.

Se nenhuma ficha do arquivo coincidir com a base, o script para sem gravar. Aí ou o formato mudou (use `--substituir` para adotar o arquivo) ou o CSV traz só o período novo, sem o histórico (`--sem-sobreposicao` acrescenta mesmo assim).

#### CAPE/SESP (Polícia Militar e Polícia Civil)

A base acumulada precisa ter a Guarda antes (`npm run importar-gmc`). Depois:

```bash
npm run importar-sesp                       # baixa todos os anos de Curitiba
npm run importar-sesp -- --anos 2026        # só um ano, para atualizar o período recente
npm run importar-sesp -- --arquivo data/sesp/2026-12-08_cape-curitiba.json.gz   # reimporta sem baixar
```

O painel da CAPE é um Qlik Sense público. O script abre uma sessão anônima no Engine API (`wss://bi2.pr.gov.br/app/7b305a9c-4a32-4746-8af5-d3f93270b4e5`). Seleciona o município CURITIBA e lê, um ano por vez, a tabela `base_natureza_v2_publico`. É a mesma tabela do objeto "Base de Dados" (`BmdvUpE`) da folha "Natureza/Ambiente". Não há CSV nem exportação. O caminho está documentado no cabeçalho de `scripts/importar-sesp.ts`.

- A extração bruta vai para `data/sesp/AAAA-MM-DD_cape-curitiba.json.gz`, com a data da consulta. Fica fora do git.
- Um BOU pode ter várias naturezas e vários ambientes, e por isso aparece em várias linhas. Cada par (BOU, natureza, consumada/tentada) vira uma ficha `cape-<ID>-<código>`. Tentada vai em `subcategoria: "tentada"`.
- O ambiente (RESIDENCIA, PUBLICO, OUTROS…) é um tipo de local, não um lugar. Não vai para o app; o relatório traz a contagem.
- O bairro é o texto digitado no boletim. Ele é casado com o IPPUC por `bairroKey` (`scripts/lib/nomes.ts`). Bairro de município vizinho (Weissópolis, Campo Pequeno, Guatupé…) indica que a ficha não é de Curitiba. Ela fica na base com `municipio` e sai do app; o relatório a lista em `foraDeCuritiba`. Bairro vazio ou desconhecido conta só no total da cidade e aparece em `semBairroIppuc`. Para corrigir, acrescente um apelido em `BAIRRO_ALIASES` (ou o município em `MUNICIPIO_DO_BAIRRO`) e rode de novo com `--arquivo`: as fichas da SESP que vierem na extração são regravadas.
- Ficha com o mesmo id já gravado não entra de novo. A Guarda não é tocada.
- Cada ano extraído substitui o que a base tem da SESP naquele ano. Ficha gravada com data nesse ano que não vier na extração nova sai da base; o relatório conta as removidas por ano (`removidas`). Anos não extraídos ficam como estão. O motivo está na Nota Técnica CAPE 001/2008, citada no [painel da CAPE](https://www.seguranca.pr.gov.br/CAPE/Estatisticas): a estatística é "conjuntural". Um BOU pode ser reclassificado (a tentativa de homicídio que vira homicídio "desqualifica a primeira natureza"), e como o id da ficha inclui a natureza, a versão antiga contaria junto com a nova. Se um ano vier vazio e a base tiver fichas dele, o script para sem gravar.
- A data da ficha é a data do fato, não a do registro (mesma nota). Vítimas registram fatos de meses ou anos antes, então os números de um ano continuam mudando nas extrações seguintes. Vale reextrair os anos recentes (`--anos`) a cada atualização.
- A nota não diz se o bairro do BOU é o local do fato ou o da vítima. Em golpe à distância, ele tende a ser onde a vítima estava; por isso o estelionato começa desligado no filtro, com uma ressalva.
- As Mortes Violentas Intencionais vêm de outra tabela (`base_scol_v2_publico`), uma linha por vítima. Cada vítima vira uma ficha. A linha "CRIMES VIOLENTOS LETAIS INTENCIONAIS (CVLI)" é um total que repete as vítimas e é descartada. A morte por intervenção de agente do Estado (MILAE) é gravada e fica fora do mapa: o painel a trata como excludente de ilicitude.

O relatório fica em `data/relatorio-sesp.json`: linhas lidas, fichas, BOUs, quantas ficaram sem bairro IPPUC e quais naturezas ficaram fora do mapa.

### Mapa

A geometria vai direto para o worker do MapLibre. A intensidade de cada trecho fica em `feature-state`, então mudar filtro ou ano não reenvia geometria nem refaz tiles. A troca de tema recria as camadas no `style.load`. Detalhes em `AGENTS.md`.
