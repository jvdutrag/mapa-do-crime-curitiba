// Extensões `.ts` explícitas: também roda no script de normalização (Node).
import type { CrimeCategoryId } from '../types/crime.ts'
import { MAPEAMENTO_GMC } from './mapeamentoGmc.ts'
import { MAPEAMENTO_SESP } from './mapeamentoSesp.ts'

/** De onde veio a ficha. Ausente vale Guarda Municipal. */
export type FonteOcorrencia = 'gm' | 'sesp'

/** Separador entre natureza e subcategoria nas tabelas de mapeamento. */
export const SUBTYPE_SEPARATOR = '›'

/**
 * Normaliza a natureza para comparação tolerante:
 * "Seqüestro  e Cárcere Privado." → "sequestro e carcere privado"
 */
export function normalizeRawType(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.;,]+$/, '')
    .trim()
}

const lookupKey = (rawType: string, subtype?: string) =>
  subtype === undefined ? normalizeRawType(rawType) : `${normalizeRawType(rawType)}${SUBTYPE_SEPARATOR}${normalizeRawType(subtype)}`

function buildLookup(entries: readonly { raw: string; id: CrimeCategoryId }[], origem: string): Map<string, CrimeCategoryId> {
  const lookup = new Map<string, CrimeCategoryId>()
  for (const { raw, id } of entries) {
    const [rawType, subtype] = raw.split(SUBTYPE_SEPARATOR)
    const key = lookupKey(rawType, subtype)
    const existing = lookup.get(key)
    if (existing && existing !== id) console.warn(`[${origem}] "${raw}" mapeada em "${existing}" e "${id}".`)
    lookup.set(key, id)
  }
  return lookup
}

const POR_FONTE: Record<FonteOcorrencia, Map<string, CrimeCategoryId>> = {
  gm: buildLookup(
    MAPEAMENTO_GMC.map((regra) => ({ raw: regra.natureza, id: regra.categoria })),
    'mapeamentoGmc',
  ),
  sesp: buildLookup(
    MAPEAMENTO_SESP.map((regra) => ({ raw: regra.natureza, id: regra.categoria })),
    'mapeamentoSesp',
  ),
}

/**
 * Categoria exibida para uma natureza (e subcategoria), ou `null` se ela não
 * deve aparecer no mapa. A regra "Natureza › Subcategoria" vence a da natureza.
 * `fonte` escolhe a tabela: Guarda (`gm`, o padrão) ou CAPE (`sesp`).
 */
export function categorize(
  rawType: string | null | undefined,
  subtype?: string | null,
  fonte: FonteOcorrencia = 'gm',
): CrimeCategoryId | null {
  if (!rawType) return null
  const lookup = POR_FONTE[fonte]
  return (subtype ? lookup.get(lookupKey(rawType, subtype)) : undefined) ?? lookup.get(lookupKey(rawType)) ?? null
}

/**
 * Se a categoria vem de uma regra "Natureza › Subcategoria" (em qualquer
 * fonte). Nesse caso a natureza é só o grupo da fonte e pode contradizer a
 * categoria (ex.: "Crime ambiental › Perturbação de Sossego" é sossego).
 */
export function hasSubtypeRule(rawType: string, subtype: string | null | undefined): boolean {
  if (!subtype) return false
  const key = lookupKey(rawType, subtype)
  return Object.values(POR_FONTE).some((lookup) => lookup.has(key))
}
