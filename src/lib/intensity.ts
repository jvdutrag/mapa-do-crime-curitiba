import { RATE_SMOOTHING_KM } from '../config/map'
import type { Counts, DataSummary } from '../types/crime'

/** Filtro atual: categorias visíveis (por índice de `CATEGORY_IDS`) e ano (`-1` = todos). */
export interface CountFilter {
  visible: readonly boolean[]
  yearIndex: number
}

/** Soma as contagens que passam no filtro. */
export function sumCounts(counts: Counts, { visible, yearIndex }: CountFilter): number {
  let n = 0
  for (let i = 0; i < counts.length; i += 3) {
    if ((yearIndex < 0 || counts[i] === yearIndex) && visible[counts[i + 1]]) n += counts[i + 2]
  }
  return n
}

/** Total por categoria (índice de `CATEGORY_IDS`) no ano, ignorando a visibilidade. */
export function countsByCategory(counts: Counts, yearIndex: number, categories: number): number[] {
  const out = new Array<number>(categories).fill(0)
  for (let i = 0; i < counts.length; i += 3) {
    if (yearIndex < 0 || counts[i] === yearIndex) out[counts[i + 1]] += counts[i + 2]
  }
  return out
}

/** Intensidade em [0, 1] por trecho e por bairro. Itens sem ocorrência no filtro ficam de fora. */
export interface Intensity {
  segments: Map<string, number>
  bairros: Map<string, number>
}

/**
 * Taxa = ocorrências por km de rua, para avenidas longas não parecerem piores
 * do que são. Nos trechos, o comprimento ganha `RATE_SMOOTHING_KM` para um
 * trecho de 30 m com uma ocorrência não virar "33 por km".
 *
 * A cor usa o PERCENTIL da taxa entre os itens com ocorrência no filtro, e
 * não a taxa absoluta: a escala se ajusta sozinha a filtros com poucos casos
 * (ex.: só homicídios) e não é dominada por meia dúzia de trechos extremos.
 */
export function computeIntensity(summary: DataSummary, filter: CountFilter): Intensity {
  const segRates: [string, number][] = []
  for (const [id, seg] of summary.segments) {
    const n = sumCounts(seg.counts, filter)
    if (n) segRates.push([id, n / (seg.lengthM / 1000 + RATE_SMOOTHING_KM)])
  }
  const bairroRates: [string, number][] = []
  for (const [id, b] of summary.bairros) {
    const n = sumCounts(b.counts, filter)
    if (n && b.streetKm) bairroRates.push([id, n / b.streetKm])
  }
  return { segments: percentileRanks(segRates), bairros: percentileRanks(bairroRates) }
}

/** Posição de cada valor na distribuição, em [0, 1]. Empates recebem a posição média. */
function percentileRanks(values: [string, number][]): Map<string, number> {
  const sorted = values.sort((a, b) => a[1] - b[1])
  const out = new Map<string, number>()
  const last = sorted.length - 1
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1][1] === sorted[i][1]) j++
    const t = last > 0 ? (i + j) / 2 / last : 1
    for (let k = i; k <= j; k++) out.set(sorted[k][0], t)
    i = j + 1
  }
  return out
}
