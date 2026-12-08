/**
 * Vias e bairros do IPPUC, mais os trechos manuais de
 * `scripts/aliases-logradouros.json`, e a geração dos arquivos do app a partir
 * da base acumulada.
 *
 * Os dois importadores usam isto:
 *  - `importar-gmc.ts` casa o logradouro da Guarda com um trecho (índices e apelidos);
 *  - `importar-sesp.ts` só resolve o bairro (a CAPE não tem rua).
 * Os dois regeram `public/data/` com `gerarDadosDoApp`, a partir da base inteira
 * (Guarda + SESP). Por isso os trechos manuais são carregados sempre: uma ficha
 * da Guarda pode estar num trecho que só existe nos apelidos.
 *
 * Os shapefiles do IPPUC são baixados para `data/ippuc/` na primeira execução.
 */
import { readFileSync } from 'node:fs'
import type { Position } from 'geojson'
import { escreverDadosDoApp, type Ocorrencia, type TrechoApp } from './dadosApp.ts'
import { lengthMeters, loadBairros, loadStreets, positionInMeters } from './ippuc.ts'
import { aliasKey, bairroKey, coreKey, fullKey, looseKey, looseTokens, nameVariants, slug } from './nomes.ts'

export type Bairro = Awaited<ReturnType<typeof loadBairros>>[number]
type Index = Map<string, Set<string>>

/** Trecho = linhas de uma via (CODVIA) dentro de um bairro. Trechos na divisa entram nos dois bairros. */
export interface Trecho {
  codvia: string
  bairroKey: string
  lines: Position[][]
}

export const segmentKey = (codvia: string, bk: string) => `${codvia}@${slug(bk)}`

export async function carregarVias(dirIppuc: string, arquivoApelidos: string) {
  const [pieces, bairros] = await Promise.all([loadStreets(dirIppuc), loadBairros(dirIppuc)])
  const bairroByKey = new Map(bairros.map((b) => [b.key, b]))
  const chavePorSlug = new Map(bairros.map((b) => [slug(b.key), b.key]))

  const segments = new Map<string, Trecho>()
  const index = {
    fullAtual: new Map(),
    coreAtual: new Map(),
    fullAntigo: new Map(),
    coreAntigo: new Map(),
    looseAtual: new Map(),
  } satisfies Record<string, Index>
  const addTo = (idx: Index, key: string, codvia: string) => {
    if (!key) return
    let set = idx.get(key)
    if (!set) idx.set(key, (set = new Set()))
    set.add(codvia)
  }

  /** Vias de cada bairro e nomes atuais (em `looseTokens`) de cada via, para a comparação aproximada. */
  const streetsByBairro = new Map<string, Set<string>>()
  const looseNamesByStreet = new Map<string, string[][]>()
  /** Bairros vizinhos: os que têm algum trecho de rua na divisa entre os dois. */
  const neighbors = new Map<string, Set<string>>()

  for (const piece of pieces) {
    for (const bk of piece.bairroKeys) {
      const key = segmentKey(piece.codvia, bk)
      let seg = segments.get(key)
      if (!seg) segments.set(key, (seg = { codvia: piece.codvia, bairroKey: bk, lines: [] }))
      seg.lines.push(...piece.lines)
      let streets = streetsByBairro.get(bk)
      if (!streets) streetsByBairro.set(bk, (streets = new Set()))
      streets.add(piece.codvia)
      for (const other of piece.bairroKeys) {
        if (other === bk) continue
        let set = neighbors.get(bk)
        if (!set) neighbors.set(bk, (set = new Set()))
        set.add(other)
      }
    }
    for (const name of piece.names.flatMap(nameVariants)) {
      addTo(index.fullAtual, fullKey(name), piece.codvia)
      addTo(index.coreAtual, coreKey(name), piece.codvia)
      addTo(index.looseAtual, looseKey(name), piece.codvia)
      const loose = looseNamesByStreet.get(piece.codvia) ?? []
      const tokens = looseTokens(name)
      if (tokens.length && !loose.some((t) => t.join(' ') === tokens.join(' '))) loose.push(tokens)
      looseNamesByStreet.set(piece.codvia, loose)
    }
    for (const name of piece.oldNames.flatMap(nameVariants)) {
      addTo(index.fullAntigo, fullKey(name), piece.codvia)
      addTo(index.coreAntigo, coreKey(name), piece.codvia)
    }
  }

  const segmentLength = new Map([...segments].map(([k, s]) => [k, lengthMeters(s.lines)]))

  // Apelidos (scripts/aliases-logradouros.json): logradouro da base → vias do IPPUC.
  const aliases = new Map<string, Set<string>>()
  const trechosConfirmados = new Map<string, { codvia: string; segBairro: string }>()
  const referenciasDeTrecho = new Map<string, string>()
  const somenteBairro = new Map<string, string>()
  const knownStreets = new Set(pieces.map((p) => p.codvia))
  const ippucName = new Map(pieces.map((p) => [p.codvia, p.names[0] ?? p.codvia]))
  for (const [name, targets] of Object.entries(JSON.parse(readFileSync(arquivoApelidos, 'utf8')) as Record<string, unknown>)) {
    if (name.startsWith('$')) continue
    const [logradouro, bairro] = name.split('@')
    const bk = bairroKey(bairro ?? '')
    const key = bairro ? `${aliasKey(logradouro)}@${bk}` : aliasKey(name)
    if (!Array.isArray(targets)) {
      if (!bk || !targets || typeof targets !== 'object') throw new Error(`[apelidos] Trecho manual sem bairro válido: ${name}`)
      // Vale também para bairro fora do IPPUC (ex.: Campo Pequeno, em Colombo): a ficha conserva o bairro da fonte.
      if ('trechoConfirmado' in targets && typeof targets.trechoConfirmado === 'string') {
        referenciasDeTrecho.set(key, targets.trechoConfirmado)
        continue
      }
      if (!bairroByKey.has(bk)) throw new Error(`[apelidos] Trecho manual sem bairro válido: ${name}`)
      if ('somenteBairro' in targets && typeof targets.somenteBairro === 'string' && targets.somenteBairro.trim()) {
        somenteBairro.set(key, targets.somenteBairro)
        continue
      }
      let lines: Position[][]
      let descricao: string
      if ('viasJuntas' in targets && Array.isArray(targets.viasJuntas) && targets.viasJuntas.length >= 2) {
        lines = targets.viasJuntas.flatMap((via: string) => {
          const seg = segments.get(segmentKey(via, bk))
          if (!seg) throw new Error(`[apelidos] Via ${via} ausente em ${bairro}: ${name}`)
          return seg.lines
        })
        descricao = targets.viasJuntas.map((via: string) => ippucName.get(via)).join(' + ')
      } else if ('tracadoAproximado' in targets && Array.isArray(targets.tracadoAproximado) && targets.tracadoAproximado.length >= 2) {
        lines = [
          targets.tracadoAproximado.map((p: unknown) => {
            if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)
              throw new Error(`[apelidos] Coordenada inválida: ${name}`)
            return positionInMeters([p[0], p[1]])
          }),
        ]
        descricao = `${logradouro} (traçado aproximado)`
      } else throw new Error(`[apelidos] Definição de trecho inválida: ${name}`)

      const codvia = `manual-${slug(logradouro)}-${slug(bk)}`
      const id = segmentKey(codvia, bk)
      segments.set(id, { codvia, bairroKey: bk, lines })
      segmentLength.set(id, lengthMeters(lines))
      ippucName.set(codvia, descricao)
      aliases.set(key, new Set([codvia]))
      continue
    }
    const codvias = new Set<string>()
    for (const target of targets as string[]) {
      const found = knownStreets.has(target)
        ? [target]
        : [...(index.fullAtual.get(fullKey(target)) ?? index.coreAtual.get(coreKey(target)) ?? [])]
      if (!found.length) console.warn(`[apelidos] "${target}" (de "${name}") não encontrado no IPPUC.`)
      for (const c of found) codvias.add(c)
    }
    if (codvias.size) aliases.set(key, codvias)
  }
  // Uma referência também pode apontar para um traçado manual declarado mais adiante.
  for (const [key, id] of referenciasDeTrecho) {
    const trecho = segments.get(id)
    if (!trecho) throw new Error(`[apelidos] Trecho inexistente: ${id}`)
    trechosConfirmados.set(key, { codvia: trecho.codvia, segBairro: trecho.bairroKey })
  }

  return {
    bairros,
    bairroByKey,
    /** Bairro já normalizado: o id gravado, senão o nome da ficha. */
    chaveBairro: (bairroId: string | null, bairro: string): string =>
      (bairroId && chavePorSlug.get(bairroId)) || bairroKey(bairro),
    segments,
    segmentLength,
    index,
    streetsByBairro,
    looseNamesByStreet,
    neighbors,
    aliases,
    trechosConfirmados,
    somenteBairro,
    ippucName,
  }
}

export type Vias = Awaited<ReturnType<typeof carregarVias>>

/**
 * Regera `public/data/` a partir da base inteira. O nome de cada trecho é o
 * logradouro mais frequente nas fichas (só a Guarda tem logradouro).
 */
export function gerarDadosDoApp(opts: {
  vias: Vias
  ocorrencias: Ocorrencia[]
  saida: string
  manifesto: string
  geradoEm: string
  fonte: string
}) {
  const { vias, ocorrencias } = opts
  const streetNameCounts = new Map<string, Map<string, number>>()
  for (const o of ocorrencias) {
    if (!o.segmentId || !o.logradouro) continue
    const codvia = o.segmentId.slice(0, o.segmentId.lastIndexOf('@'))
    let names = streetNameCounts.get(codvia)
    if (!names) streetNameCounts.set(codvia, (names = new Map()))
    names.set(o.logradouro, (names.get(o.logradouro) ?? 0) + 1)
  }

  const usedSegments = new Set(ocorrencias.map((o) => o.segmentId).filter((s): s is string => s !== null))
  const trechos = new Map<string, TrechoApp>()
  for (const id of usedSegments) {
    const seg = vias.segments.get(id)
    if (!seg || vias.segmentLength.get(id) === undefined) {
      console.warn(`Trecho ${id} está na base e não existe mais no IPPUC ou nos apelidos. As fichas dele saem sem geometria nesta geração.`)
      continue
    }
    trechos.set(id, {
      nome: mostFrequent(streetNameCounts.get(seg.codvia)),
      bairroId: slug(seg.bairroKey),
      comprimentoM: Math.round(vias.segmentLength.get(id)!),
      lines: seg.lines,
    })
  }
  const viasPorBairro = new Map<string, number>()
  for (const [id, seg] of vias.segments)
    viasPorBairro.set(seg.bairroKey, (viasPorBairro.get(seg.bairroKey) ?? 0) + vias.segmentLength.get(id)!)

  const app = escreverDadosDoApp({
    saida: opts.saida,
    manifesto: opts.manifesto,
    geradoEm: opts.geradoEm,
    fonte: opts.fonte,
    ocorrencias,
    trechos,
    bairros: vias.bairros.map((b) => ({
      id: slug(b.key),
      nome: b.nome,
      geometry: b.geometry,
      viasKm: (viasPorBairro.get(b.key) ?? 0) / 1000,
    })),
  })
  return { ...app, trechos: trechos.size }
}

function mostFrequent(counts: Map<string, number> | undefined): string {
  if (!counts) return ''
  return [...counts].sort((a, b) => b[1] - a[1])[0][0]
}
