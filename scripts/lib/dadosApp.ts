/**
 * Arquivos consumidos pelo app, gerados a partir das ocorrências normalizadas.
 *
 * Em public/data/ (vão para o git; um registro por linha para os diffs ficarem pequenos):
 *   resumo.json               contagens trecho × ano × categoria e bairro × ano × categoria,
 *                             carregado no início: pinta o mapa e alimenta os filtros
 *   trechos.geo.json          geometria dos trechos com ao menos uma ocorrência exibível
 *   bairros.geo.json          divisa de bairros simplificada (sem frestas entre vizinhos)
 *   ocorrencias/<bairro>/<ano>.json
 *                             detalhes, carregados sob demanda ao abrir um bairro
 *                             ou um trecho: o ano filtrado, ou o mais recente
 *                             primeiro e os anteriores em seguida. Um arquivo
 *                             por ano mantém o primeiro clique leve mesmo com a
 *                             SESP (o Centro passa de 1 MB por ano). Ocorrência
 *                             sem rua fica na chave `@<bairroId>` (`semRuaId`);
 *                             não entra na geometria.
 * E src/data/arquivos.json: hash do conteúdo de cada arquivo, usado como `?v=`
 * nas URLs para o navegador nunca usar uma versão velha do cache.
 *
 * Só naturezas com regra na tabela da fonte entram nos arquivos
 * (`mapeamentoGmc.ts` ou `mapeamentoSesp.ts`). As demais aparecem apenas
 * como totais em `resumo.ocultas`.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Feature, Geometry, LineString, MultiLineString, Polygon, Position } from 'geojson'
import { CATEGORY_IDS } from '../../src/config/crimeCategories.ts'
import { categorize, type FonteOcorrencia } from '../../src/lib/classify.ts'
import { semRuaId, type CrimeCategoryId } from '../../src/types/crime.ts'
import { projectPosition } from './ippuc.ts'
import { dedupe, localMeters, mergeLines, simplifyLine, simplifyPolygons } from './simplificar.ts'

/** Ocorrência normalizada. Campos opcionais são omitidos quando vazios. */
export interface Ocorrencia {
  /** OCORRENCIA_CODIGO; sem código, "156-<protocolo>" ou "linha-<n>". */
  id: string
  /** NATUREZA1_DESCRICAO, exatamente como na base. */
  natureza: string
  /** SUBCATEGORIA1_DESCRICAO. */
  subcategoria?: string
  /** OCORRENCIA_DATA + OCORRENCIA_HORA, ISO 8601 com fuso de Brasília. A hora é a de cadastro. */
  occurredAt: string
  /** Bairro do IPPUC (`null` se o nome da base não foi reconhecido). */
  bairroId: string | null
  /** Nome do bairro (IPPUC; ou o texto original, se não reconhecido). */
  bairro: string
  /** LOGRADOURO_NOME original. */
  logradouro: string
  /**
   * Trecho em trechos.geo.json.
   * `null` quando a fonte não tem rua, ou quando o logradouro não casou:
   * a ficha continua no bairro, na chave `semRuaId(bairroId)`.
   */
  segmentId: string | null
  flagrante: boolean
  /** EQUIPAMENTO_URBANO_NOME (terminal, praça, escola...). */
  equipamentoUrbano?: string
  /** ORIGEM_CHAMADO_DESCRICAO (156, 153, CIOSP (190)...). */
  origemChamado?: string
  /**
   * Município de fora de Curitiba a que o bairro informado pertence (ficha da
   * SESP marcada como Curitiba com bairro de Pinhais, Colombo...). A ficha
   * fica na base e não entra em nenhuma contagem do app.
   */
  municipio?: string
  /**
   * Quem produziu a ficha. Ausente é a Guarda (`gm`).
   * `sesp` usa `MAPEAMENTO_SESP`; `gm` (ou ausente) usa `MAPEAMENTO_GMC`.
   */
  fonte?: FonteOcorrencia
}

export interface TrechoApp {
  /** Nome mais frequente da via nas ocorrências. */
  nome: string
  /** Bairro do trecho (pode diferir do bairro da ocorrência, ex.: rua na divisa). */
  bairroId: string
  comprimentoM: number
  /** Linhas em UTM (metros). */
  lines: Position[][]
}

export interface BairroApp {
  id: string
  nome: string
  /** WGS84. */
  geometry: Geometry
  /** Extensão de todas as vias do bairro no IPPUC. */
  viasKm: number
}

/** Versão do formato dos arquivos. Mude junto com o leitor em src/data/loadCrimes.ts. */
const VERSAO = 3
/** Tolerância do Douglas-Peucker: trechos em metros (UTM), bairros em metros aproximados. */
const TOLERANCIA_TRECHO_M = 1.5
const TOLERANCIA_BAIRRO_M = 4

export function escreverDadosDoApp(opts: {
  saida: string
  manifesto: string
  geradoEm: string
  fonte: string
  ocorrencias: Ocorrencia[]
  trechos: Map<string, TrechoApp>
  bairros: BairroApp[]
}) {
  const { saida, ocorrencias, trechos } = opts
  const catIndex = new Map(CATEGORY_IDS.map((c, i) => [c, i]))
  const anos = [...new Set(ocorrencias.map((o) => Number(o.occurredAt.slice(0, 4))))].sort((a, b) => a - b)
  const anoIndex = new Map(anos.map((a, i) => [a, i]))

  const totais = new Map<string, number>()
  const porTrecho = new Map<string, Map<string, number>>()
  const porBairro = new Map<string, Map<string, number>>()
  const porCategoria = Object.fromEntries(CATEGORY_IDS.map((c) => [c, 0])) as Record<CrimeCategoryId, number>
  const ocultasPorAno = anos.map(() => 0)
  const ocultasPorNatureza = new Map<string, Map<string, number>>()
  const naturezasExibidas = new Set<string>()
  /**
   * Detalhes por bairro do arquivo. Com trecho, é o bairro da via (pode divergir
   * na divisa). Sem trecho, é o bairro informado na ocorrência.
   */
  const detalhes = new Map<string, { o: Ocorrencia; cat: number; seg: string }[]>()
  let semTrecho = 0
  let foraDeCuritiba = 0

  for (const o of ocorrencias) {
    if (o.municipio) {
      foraDeCuritiba++
      continue
    }
    const y = anoIndex.get(Number(o.occurredAt.slice(0, 4)))!
    const category = categorize(o.natureza, o.subcategoria, o.fonte ?? 'gm')
    if (!category) {
      ocultasPorAno[y]++
      const subs = ocultasPorNatureza.get(o.natureza) ?? new Map<string, number>()
      const sub = o.subcategoria ?? ''
      subs.set(sub, (subs.get(sub) ?? 0) + 1)
      ocultasPorNatureza.set(o.natureza, subs)
      continue
    }
    naturezasExibidas.add(o.natureza)
    porCategoria[category]++
    const c = catIndex.get(category)!
    const key = `${y},${c}`
    increment(totais, key)
    if (o.bairroId) increment(mapIn(porBairro, o.bairroId), key)
    const trecho = o.segmentId ? trechos.get(o.segmentId) : undefined
    // Sem geometria (rua ausente na fonte, ou logradouro que não casou):
    // a ficha fica no bairro informado, fora do mapa de ruas.
    const bairroDoArquivo = trecho?.bairroId ?? o.bairroId
    if (!o.segmentId || !trecho) semTrecho++
    if (!bairroDoArquivo) continue
    const seg = trecho && o.segmentId ? o.segmentId : semRuaId(bairroDoArquivo)
    if (trecho && o.segmentId) increment(mapIn(porTrecho, o.segmentId), key)
    const list = detalhes.get(bairroDoArquivo) ?? []
    list.push({ o, cat: c, seg })
    detalhes.set(bairroDoArquivo, list)
  }

  // Naturezas fora do mapa. Se parte da natureza é exibida (ex.: "Tentativa"),
  // lista as subcategorias que ficaram de fora.
  const ocultas: [string, number][] = []
  for (const [natureza, subs] of ocultasPorNatureza) {
    if (naturezasExibidas.has(natureza))
      for (const [sub, n] of subs) ocultas.push([`${natureza} › ${sub || '(sem subcategoria)'}`, n])
    else ocultas.push([natureza, [...subs.values()].reduce((a, b) => a + b, 0)])
  }
  ocultas.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))

  rmSync(join(saida, 'ocorrencias'), { recursive: true, force: true })
  // Formato antigo: um JSON de 67 MB e GeoJSON com outro nome.
  for (const old of ['ocorrencias.json', 'trechos.geojson', 'bairros.geojson']) rmSync(join(saida, old), { force: true })
  mkdirSync(join(saida, 'ocorrencias'), { recursive: true })
  const versoes: Record<string, string> = {}
  const tamanhos: Record<string, number> = {}
  const write = (rel: string, content: string) => {
    writeFileSync(join(saida, rel), content)
    tamanhos[rel] = Buffer.byteLength(content)
    return hash(content)
  }

  // ---- trechos.geo.json
  const idsTrechos = [...porTrecho.keys()].sort()
  const toMeters = localMeters(-25.45)
  const featuresTrechos = idsTrechos.map((id): Feature<LineString | MultiLineString> => {
    const t = trechos.get(id)!
    const lines = mergeLines(t.lines)
      .map((l) => dedupe(simplifyLine(l, TOLERANCIA_TRECHO_M).map(projectPosition)))
      .filter((l) => l.length >= 2)
    return {
      type: 'Feature',
      properties: { s: id, n: t.nome },
      geometry: lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines },
    }
  })
  versoes['trechos.geo.json'] = write('trechos.geo.json', featureCollection(featuresTrechos))

  // ---- bairros.geo.json
  const polygons = opts.bairros.map((b) => {
    if (b.geometry.type !== 'Polygon') throw new Error(`Bairro ${b.id}: geometria ${b.geometry.type} não suportada`)
    return b.geometry
  })
  const simplificados = simplifyPolygons(polygons, TOLERANCIA_BAIRRO_M, toMeters)
  const featuresBairros = opts.bairros.map((b, i): Feature<Polygon> => ({
    type: 'Feature',
    properties: { id: b.id, nome: b.nome },
    geometry: simplificados[i],
  }))
  versoes['bairros.geo.json'] = write('bairros.geo.json', featureCollection(featuresBairros))

  // ---- resumo.json
  const bairrosResumo = opts.bairros.map((b, i): [string, unknown] => [
    b.id,
    {
      nome: b.nome,
      viasKm: Math.round(b.viasKm * 10) / 10,
      bbox: bbox(simplificados[i].coordinates[0]),
      c: flatten(porBairro.get(b.id)),
    },
  ])
  const trechosResumo = idsTrechos.map((id): [string, unknown] => [id, [trechos.get(id)!.comprimentoM, ...flatten(porTrecho.get(id))]])
  const cabecalho = {
    versao: VERSAO,
    geradoEm: opts.geradoEm,
    fonte: opts.fonte,
    anos,
    categorias: CATEGORY_IDS,
    totais: flatten(totais),
    ocultas: { porAno: ocultasPorAno, porNatureza: ocultas },
  }
  versoes['resumo.json'] = write(
    'resumo.json',
    `${JSON.stringify(cabecalho).slice(0, -1)},\n"bairros":{\n${entryLines(bairrosResumo)}\n},\n"trechos":{\n${entryLines(trechosResumo)}\n}}\n`,
  )

  // ---- ocorrencias/<bairro>/<ano>.json
  const versoesDetalhes: Record<string, Record<string, string>> = {}
  for (const [bairroId, lista] of [...detalhes].sort((a, b) => a[0].localeCompare(b[0]))) {
    const porAno = new Map<string, typeof lista>()
    for (const d of lista) {
      const ano = d.o.occurredAt.slice(0, 4)
      const doAno = porAno.get(ano) ?? []
      doAno.push(d)
      porAno.set(ano, doAno)
    }
    mkdirSync(join(saida, 'ocorrencias', bairroId), { recursive: true })
    versoesDetalhes[bairroId] = {}
    for (const [ano, doAno] of [...porAno].sort((a, b) => a[0].localeCompare(b[0])))
      versoesDetalhes[bairroId][ano] = write(`ocorrencias/${bairroId}/${ano}.json`, arquivoDeDetalhes(bairroId, Number(ano), doAno))
  }

  mkdirSync(dirname(opts.manifesto), { recursive: true })
  writeFileSync(opts.manifesto, JSON.stringify({ ...versoes, ocorrencias: versoesDetalhes }, null, 2) + '\n')

  const exibidas = Object.values(porCategoria).reduce((a, b) => a + b, 0)
  return {
    exibidas,
    exibidasSemTrecho: semTrecho,
    ocultas: ocorrencias.length - exibidas - foraDeCuritiba,
    foraDeCuritiba,
    porCategoria,
    naturezasForaDoMapa: ocultas,
    trechosNoMapa: idsTrechos.length,
    bytes: tamanhos,
  }
}

// ---------------------------------------------------------------------------

/** Um arquivo de detalhes: registros posicionais + dicionários de strings, agrupados por trecho. */
function arquivoDeDetalhes(bairroId: string, ano: number, lista: { o: Ocorrencia; cat: number; seg: string }[]): string {
  const dict = {
    naturezas: dictionary(lista.map((d) => d.o.natureza)),
    subcategorias: dictionary(lista.map((d) => d.o.subcategoria)),
    logradouros: dictionary(lista.map((d) => d.o.logradouro)),
    bairros: dictionary(lista.map((d) => d.o.bairro)),
    equipamentos: dictionary(lista.map((d) => d.o.equipamentoUrbano)),
    origens: dictionary(lista.map((d) => d.o.origemChamado)),
  }
  const idx = (d: Map<string, number>, v: string | undefined) => (v ? d.get(v)! : -1)
  const porSeg = new Map<string, string[]>()
  lista.sort((a, b) => a.seg.localeCompare(b.seg) || a.o.occurredAt.localeCompare(b.o.occurredAt) || a.o.id.localeCompare(b.o.id))
  for (const { o, cat, seg } of lista) {
    const row = [
      o.id,
      o.occurredAt.slice(0, 19), // sem o fuso: é sempre -03:00
      cat,
      idx(dict.naturezas, o.natureza),
      idx(dict.subcategorias, o.subcategoria),
      idx(dict.logradouros, o.logradouro),
      idx(dict.bairros, o.bairro),
      o.flagrante ? 1 : 0,
      idx(dict.equipamentos, o.equipamentoUrbano),
      idx(dict.origens, o.origemChamado),
    ]
    const rows = porSeg.get(seg) ?? []
    rows.push(JSON.stringify(row))
    porSeg.set(seg, rows)
  }
  const head = {
    versao: VERSAO,
    bairro: bairroId,
    ano,
    campos: ['id', 'dataHora', 'categoria', 'natureza', 'subcategoria', 'logradouro', 'bairro', 'flagrante', 'equipamento', 'origem'],
    categorias: CATEGORY_IDS,
    ...Object.fromEntries(Object.entries(dict).map(([k, d]) => [k, [...d.keys()]])),
  }
  const segs = [...porSeg].map(([seg, rows]) => `${JSON.stringify(seg)}:[\n${rows.join(',\n')}\n]`).join(',\n')
  return `${JSON.stringify(head).slice(0, -1)},\n"trechos":{\n${segs}\n}}\n`
}

function increment(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function mapIn<K, V>(map: Map<K, Map<string, V>>, key: K): Map<string, V> {
  let inner = map.get(key)
  if (!inner) map.set(key, (inner = new Map()))
  return inner
}

/** Contagens "ano,categoria" → [ano, categoria, n, ...], em ordem estável. */
function flatten(counts: Map<string, number> | undefined): number[] {
  if (!counts) return []
  return [...counts]
    .map(([k, n]) => [...k.split(',').map(Number), n])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .flat()
}

/** Strings distintas em ordem alfabética → índice. */
function dictionary(values: (string | undefined)[]): Map<string, number> {
  const sorted = [...new Set(values.filter((v): v is string => !!v))].sort()
  return new Map(sorted.map((v, i) => [v, i]))
}

function bbox(ring: Position[]): [number, number, number, number] {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of ring) {
    w = Math.min(w, x)
    s = Math.min(s, y)
    e = Math.max(e, x)
    n = Math.max(n, y)
  }
  return [w, s, e, n]
}

function entryLines(entries: [string, unknown][]): string {
  return entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')
}

function featureCollection(features: Feature[]): string {
  return `{"type":"FeatureCollection","features":[\n${features.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`
}

function hash(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 10)
}
