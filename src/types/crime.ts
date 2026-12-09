/**
 * Modelo de dados.
 *
 * Dois conceitos separados:
 *  - `rawType` (natureza) e `rawSubtype` (subcategoria): valores EXATOS da base.
 *  - `category`: agrupamento exibido na interface. Cada fonte traduz a sua
 *    natureza para essa categoria: Guarda em `lib/mapeamentoGmc.ts`, SESP em
 *    `lib/mapeamentoSesp.ts`. A classificação roda no build (`npm run importar-gmc` ou `importar-sesp`);
 *    natureza sem regra não chega ao navegador.
 */

/** Categorias exibidas na interface. Adicione novas aqui e em `config/crimeCategories.ts`. */
export type CrimeCategoryId =
  | 'roubo'
  | 'furto'
  | 'golpes'
  | 'dano'
  | 'homicidio'
  | 'agressao'
  | 'ameaca'
  | 'violencia_domestica'
  | 'crimes_sexuais'
  | 'vulneraveis'
  | 'discriminacao'
  | 'armas'
  | 'drogas'
  | 'sossego'
  | 'desentendimento'
  | 'ambiental'
  | 'outros'

export type CrimeCategoryGroup = 'patrimonio' | 'pessoa' | 'ordem'

export interface CrimeCategoryConfig {
  id: CrimeCategoryId
  group: CrimeCategoryGroup
  /** Rótulo exibido na interface. */
  label: string
  /** Cor da categoria na legenda e nos detalhes (hex). */
  color: string
  /** Começa desligada no filtro; "Todos" ainda a liga. */
  offByDefault?: boolean
  /** Ressalva curta, mostrada sob o rótulo no filtro. */
  note?: string
}

/**
 * Uma natureza de uma fonte, já apontando para a categoria fixa.
 * `"Natureza"` vale para todas as subcategorias. `"Natureza › Subcategoria"`
 * vale só para essa e vence a regra geral.
 */
export interface RegraNatureza {
  natureza: string
  categoria: CrimeCategoryId
}

/**
 * Chave, nos detalhes do bairro, de uma ocorrência sem rua.
 * Trecho real é `<CODVIA>@<bairroId>`. Esta chave começa com `@`, não existe
 * no IPPUC e não entra em `trechos.geo.json`.
 */
export function semRuaId(bairroId: string): string {
  return `@${bairroId}`
}

export function isSemRua(segmentId: string): boolean {
  return segmentId.startsWith('@')
}

/** Ocorrência carregada sob demanda (arquivo de detalhes do bairro). */
export interface Crime {
  id: string
  category: CrimeCategoryId
  /** Natureza exatamente como está na base (ex.: "Vias de Fato"). */
  rawType: string
  /** Subcategoria da base, quando houver. */
  rawSubtype?: string
  /** Data/hora em ISO 8601, fuso de Brasília (ex.: "2026-11-03T22:15:00-03:00"). */
  occurredAt: string
  /** Bairro informado na ocorrência. */
  neighborhood: string
  /** Logradouro como está na base. Vazio quando a fonte não informa a rua. */
  address: string
  /**
   * Trecho (via × bairro), no formato `<CODVIA>@<bairroId>`.
   * Sem rua, é `@<bairroId>` (`semRuaId`): conta no bairro e não tem geometria.
   */
  segmentId: string
  inFlagrante: boolean
  /** Equipamento urbano (terminal, praça, escola...). */
  place?: string
  /** Origem do chamado (156, 153, CIOSP...). */
  callOrigin?: string
}

/**
 * Contagens esparsas em trios planos `[ano, categoria, n, ano, categoria, n, ...]`:
 * `ano` indexa `DataSummary.years`; `categoria` indexa `CATEGORY_IDS`.
 */
export type Counts = number[]

export interface SegmentSummary {
  lengthM: number
  counts: Counts
}

export interface BairroSummary {
  name: string
  /** Extensão total de vias do bairro (IPPUC), base da taxa por km. */
  streetKm: number
  bbox: [number, number, number, number]
  /** Inclui ocorrências sem trecho identificado. */
  counts: Counts
}

/** Resumo carregado no início: suficiente para pintar o mapa e aplicar os filtros. */
export interface DataSummary {
  generatedAt: string
  source: string
  years: number[]
  /** Todas as ocorrências exibíveis, com ou sem trecho. */
  totals: Counts
  segments: Map<string, SegmentSummary>
  bairros: Map<string, BairroSummary>
  /** Registros de naturezas fora do mapa (por ano, alinhado a `years`). */
  hiddenByYear: number[]
  hiddenByRawType: [string, number][]
}
