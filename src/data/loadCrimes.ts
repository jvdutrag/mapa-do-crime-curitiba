import { CATEGORY_IDS } from '../config/crimeCategories'
import type { BairroSummary, Counts, Crime, CrimeCategoryId, DataSummary, SegmentSummary } from '../types/crime'
// Gerado por `npm run importar-gmc` / `importar-sesp`: hash do conteúdo de cada arquivo de public/data/.
import versions from './arquivos.json'

/**
 * ÚNICO ponto de entrada dos dados. Os arquivos de public/data/ são gerados
 * por `npm run importar-gmc` e `npm run importar-sesp` (formato em scripts/lib/dadosApp.ts):
 *
 *  - resumo.json: carregado no início; contagens por trecho/bairro × ano × categoria.
 *  - trechos.geo.json / bairros.geo.json (`.json`, e não `.geojson`: assim qualquer servidor comprime): buscados direto pelo worker do MapLibre
 *    (ver `dataUrl`), sem passar pela thread principal.
 *  - ocorrencias/<bairro>/<ano>.json: detalhes, carregados ao abrir o bairro ou um
 *    trecho, um ano por vez (ver `hooks/useBairroCrimes.ts`). Ocorrência sem rua
 *    fica na chave `@<bairroId>` (`semRuaId`).
 *
 * O hash vai na URL (`?v=`): um arquivo só é baixado de novo quando muda.
 */

const FORMAT_VERSION = 3
const BASE = `${import.meta.env.BASE_URL}data/`

type DataFile = 'resumo.json' | 'trechos.geo.json' | 'bairros.geo.json'

export function dataUrl(file: DataFile): string {
  return `${BASE}${file}?v=${versions[file]}`
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`)
  return res.json() as Promise<T>
}

/**
 * Converte os índices de categoria do arquivo para os de `CATEGORY_IDS`.
 * Categorias que o app não conhece (arquivo gerado com outra configuração) são descartadas.
 */
function categoryRemap(fileCategories: string[]): (number | undefined)[] {
  const ids = CATEGORY_IDS as string[]
  const remap = fileCategories.map((c) => {
    const i = ids.indexOf(c)
    return i === -1 ? undefined : i
  })
  const missing = fileCategories.filter((_, i) => remap[i] === undefined)
  if (missing.length || fileCategories.length !== ids.length) {
    console.warn('[dados] Categorias dos dados diferem de config/crimeCategories.ts. Rode `npm run importar-gmc` ou `importar-sesp`.', missing)
  }
  return remap
}

function remapCounts(counts: number[], remap: (number | undefined)[]): Counts {
  const out: number[] = []
  for (let i = 0; i < counts.length; i += 3) {
    const c = remap[counts[i + 1]]
    if (c !== undefined) out.push(counts[i], c, counts[i + 2])
  }
  return out
}

interface SummaryFile {
  versao: number
  geradoEm: string
  fonte: string
  anos: number[]
  categorias: string[]
  totais: number[]
  ocultas: { porAno: number[]; porNatureza: [string, number][] }
  bairros: Record<string, { nome: string; viasKm: number; bbox: [number, number, number, number]; c: number[] }>
  /** segmentId → [comprimentoM, ...contagens] */
  trechos: Record<string, number[]>
}

export async function loadSummary(signal?: AbortSignal): Promise<DataSummary> {
  const raw = await fetchJson<SummaryFile>(dataUrl('resumo.json'), signal)
  if (raw.versao !== FORMAT_VERSION) throw new Error(`Formato de dados ${raw.versao} não suportado (esperado ${FORMAT_VERSION}).`)
  const remap = categoryRemap(raw.categorias)

  const segments = new Map<string, SegmentSummary>()
  for (const [id, [lengthM, ...counts]] of Object.entries(raw.trechos)) {
    segments.set(id, { lengthM, counts: remapCounts(counts, remap) })
  }
  const bairros = new Map<string, BairroSummary>()
  for (const [id, b] of Object.entries(raw.bairros)) {
    bairros.set(id, { name: b.nome, streetKm: b.viasKm, bbox: b.bbox, counts: remapCounts(b.c, remap) })
  }

  const summary: DataSummary = {
    generatedAt: raw.geradoEm,
    source: raw.fonte,
    years: raw.anos,
    totals: remapCounts(raw.totais, remap),
    segments,
    bairros,
    hiddenByYear: raw.ocultas.porAno,
    hiddenByRawType: raw.ocultas.porNatureza,
  }
  if (import.meta.env.DEV) logUnmapped(summary)
  return summary
}

/** Bairro do trecho: o id é "<CODVIA>@<bairro>" (ver `segmentKey` no script de normalização). */
export function segmentBairroId(segmentId: string): string {
  return segmentId.slice(segmentId.lastIndexOf('@') + 1)
}

interface DetailsFile {
  versao: number
  categorias: string[]
  naturezas: string[]
  subcategorias: string[]
  logradouros: string[]
  bairros: string[]
  equipamentos: string[]
  origens: string[]
  /** segmentId → registros [id, dataHora, categoria, natureza, subcategoria, logradouro, bairro, flagrante, equipamento, origem] */
  trechos: Record<string, [string, string, number, number, number, number, number, 0 | 1, number, number][]>
}

/** Ocorrências do bairro, agrupadas por trecho. */
export type BairroCrimes = Map<string, Crime[]>

/** Hash de cada arquivo de detalhes: bairro → ano → hash. */
const detailVersions = versions.ocorrencias as unknown as Record<string, Record<string, string>>

/** Anos com arquivo de detalhes para o bairro, do mais recente ao mais antigo. */
export function bairroYears(bairroId: string): number[] {
  return Object.keys(detailVersions[bairroId] ?? {})
    .map(Number)
    .sort((a, b) => b - a)
}

const detailsCache = new Map<string, Promise<BairroCrimes>>()

/** Ocorrências de um bairro num ano. Cada arquivo é baixado uma vez por sessão. */
export function loadBairroYear(bairroId: string, year: number): Promise<BairroCrimes> {
  const key = `${bairroId}/${year}`
  let promise = detailsCache.get(key)
  if (!promise) {
    promise = fetchBairroYear(bairroId, year)
    // Em caso de erro, permite tentar de novo no próximo clique.
    promise.catch(() => detailsCache.delete(key))
    detailsCache.set(key, promise)
  }
  return promise
}

async function fetchBairroYear(bairroId: string, year: number): Promise<BairroCrimes> {
  const version = detailVersions[bairroId]?.[year]
  if (!version) return new Map()
  const raw = await fetchJson<DetailsFile>(`${BASE}ocorrencias/${encodeURIComponent(bairroId)}/${year}.json?v=${version}`)
  if (raw.versao !== FORMAT_VERSION) throw new Error(`Formato de dados ${raw.versao} não suportado (esperado ${FORMAT_VERSION}).`)
  const remap = categoryRemap(raw.categorias)
  const opt = (dict: string[], i: number) => (i >= 0 ? dict[i] : undefined)

  const out: BairroCrimes = new Map()
  for (const [segmentId, rows] of Object.entries(raw.trechos)) {
    const crimes: Crime[] = []
    for (const [id, dateTime, cat, nat, sub, street, bairro, flagrante, place, origin] of rows) {
      const c = remap[cat]
      if (c === undefined) continue
      crimes.push({
        id,
        category: CATEGORY_IDS[c] as CrimeCategoryId,
        rawType: raw.naturezas[nat],
        rawSubtype: opt(raw.subcategorias, sub),
        occurredAt: `${dateTime}-03:00`,
        neighborhood: raw.bairros[bairro],
        address: opt(raw.logradouros, street) ?? '',
        segmentId,
        inFlagrante: flagrante === 1,
        place: opt(raw.equipamentos, place),
        callOrigin: opt(raw.origens, origin),
      })
    }
    out.set(segmentId, crimes)
  }
  return out
}

/** Em dev, lista as naturezas que não são exibidas. Útil para revisar o mapeamento. */
function logUnmapped(summary: DataSummary) {
  const list = summary.hiddenByRawType
  if (!list.length) return
  console.groupCollapsed(`[dados] ${list.length} naturezas não exibidas no mapa`)
  console.table(list.map(([natureza, registros]) => ({ natureza, registros })))
  console.groupEnd()
}

let namesPromise: Promise<Map<string, string>> | null = null

/**
 * Nome da via de cada trecho, para o ranking de ruas. Usa a mesma URL que a
 * camada de trechos do mapa (servida do cache HTTP).
 */
export function loadSegmentNames(): Promise<Map<string, string>> {
  if (!namesPromise) {
    namesPromise = fetchJson<GeoJSON.FeatureCollection<GeoJSON.Geometry, { s: string; n: string }>>(dataUrl('trechos.geo.json')).then(
      (fc) => new Map(fc.features.map((f) => [f.properties.s, f.properties.n])),
    )
    namesPromise.catch(() => (namesPromise = null))
  }
  return namesPromise
}

let shapesPromise: Promise<Map<string, GeoJSON.Polygon>> | null = null

/**
 * Contorno de um bairro, para o modo "foco no bairro". Usa o mesmo arquivo
 * (e a mesma URL, servida do cache HTTP) que a camada de bairros do mapa.
 */
export async function loadBairroShape(bairroId: string): Promise<GeoJSON.Polygon | null> {
  if (!shapesPromise) {
    shapesPromise = fetchJson<GeoJSON.FeatureCollection<GeoJSON.Polygon, { id: string }>>(dataUrl('bairros.geo.json')).then(
      (fc) => new Map(fc.features.map((f) => [f.properties.id, f.geometry])),
    )
    shapesPromise.catch(() => (shapesPromise = null))
  }
  return (await shapesPromise).get(bairroId) ?? null
}
