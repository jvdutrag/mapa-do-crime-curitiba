/**
 * Simplificação de geometria para o app: menos vértices e bytes, sem mudança
 * visível na escala de uma rua.
 */
import type { Polygon, Position } from 'geojson'

const pointKey = (p: Position) => `${p[0]},${p[1]}`

/**
 * Emenda linhas que se tocam nas pontas (o IPPUC corta a via em cada quadra),
 * para não repetir o vértice de junção nem abrir uma linha por quadra.
 */
export function mergeLines(lines: Position[][]): Position[][] {
  const byEnd = new Map<string, number[]>()
  lines.forEach((line, i) => {
    for (const p of [line[0], line[line.length - 1]]) {
      const k = pointKey(p)
      const list = byEnd.get(k)
      if (list) list.push(i)
      else byEnd.set(k, [i])
    }
  })
  const used = new Array<boolean>(lines.length).fill(false)
  const next = (k: string) => (byEnd.get(k) ?? []).find((j) => !used[j])

  const out: Position[][] = []
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue
    used[i] = true
    let chain = [...lines[i]]
    // Para a frente...
    for (let k = pointKey(chain[chain.length - 1]), j = next(k); j !== undefined; k = pointKey(chain[chain.length - 1]), j = next(k)) {
      used[j] = true
      const l = lines[j]
      chain.push(...(pointKey(l[0]) === k ? l.slice(1) : [...l].reverse().slice(1)))
    }
    // ...e para trás.
    for (let k = pointKey(chain[0]), j = next(k); j !== undefined; k = pointKey(chain[0]), j = next(k)) {
      used[j] = true
      const l = lines[j]
      chain = [...(pointKey(l[l.length - 1]) === k ? l.slice(0, -1) : [...l].reverse().slice(0, -1)), ...chain]
    }
    out.push(chain)
  }
  return out
}

/**
 * Douglas-Peucker. `toMeters` converte a coordenada para um plano em metros
 * (identidade para UTM). Sempre mantém o primeiro e o último ponto.
 */
export function simplifyLine(line: Position[], toleranceM: number, toMeters: (p: Position) => [number, number] = (p) => [p[0], p[1]]): Position[] {
  if (line.length <= 2) return line
  const pts = line.map(toMeters)
  const keep = new Uint8Array(line.length)
  keep[0] = keep[line.length - 1] = 1
  const stack: [number, number][] = [[0, line.length - 1]]
  const tol2 = toleranceM * toleranceM
  while (stack.length) {
    const [a, b] = stack.pop()!
    let maxD = -1
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance2(pts[i], pts[a], pts[b])
      if (d > maxD) {
        maxD = d
        idx = i
      }
    }
    if (idx !== -1 && maxD > tol2) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return line.filter((_, i) => keep[i])
}

function segmentDistance2(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
  const ex = a[0] + t * dx - p[0]
  const ey = a[1] + t * dy - p[1]
  return ex * ex + ey * ey
}

/** Remove pontos repetidos em sequência (comuns depois do arredondamento). */
export function dedupe(line: Position[]): Position[] {
  return line.filter((p, i) => i === 0 || p[0] !== line[i - 1][0] || p[1] !== line[i - 1][1])
}

/** Projeção local aproximada lng/lat → metros, suficiente para medir a tolerância. */
export function localMeters(refLat: number): (p: Position) => [number, number] {
  const kx = 111_320 * Math.cos((refLat * Math.PI) / 180)
  return (p) => [p[0] * kx, p[1] * 110_540]
}

/**
 * Simplifica polígonos vizinhos sem abrir frestas: as bordas compartilhadas
 * são quebradas em ARCOS (trechos entre vértices onde muda o conjunto de
 * polígonos que tocam a borda) e cada arco é simplificado uma única vez, do
 * mesmo jeito para os dois lados. Pressupõe vértices idênticos nas bordas
 * comuns, o que vale para a divisa de bairros do IPPUC.
 */
export function simplifyPolygons(polygons: Polygon[], toleranceM: number, toMeters: (p: Position) => [number, number]): Polygon[] {
  const owners = new Map<string, Set<number>>()
  polygons.forEach((poly, i) => {
    for (const ring of poly.coordinates)
      for (const p of ring) {
        const k = pointKey(p)
        const set = owners.get(k)
        if (set) set.add(i)
        else owners.set(k, new Set([i]))
      }
  })
  // Dono de uma aresta = polígonos que contêm as duas pontas.
  const edgeOwners = (a: Position, b: Position) => {
    const oa = owners.get(pointKey(a))!
    return [...owners.get(pointKey(b))!].filter((i) => oa.has(i)).sort((x, y) => x - y).join(',')
  }

  const arcCache = new Map<string, Position[]>()
  const simplifyArc = (arc: Position[]) => {
    // Direção canônica: o mesmo arco percorrido ao contrário dá o mesmo resultado.
    const forward = pointKey(arc[0]) <= pointKey(arc[arc.length - 1])
    const canon = forward ? arc : [...arc].reverse()
    const key = canon.map(pointKey).join(';')
    let out = arcCache.get(key)
    if (!out) arcCache.set(key, (out = simplifyLine(canon, toleranceM, toMeters)))
    return forward ? out : [...out].reverse()
  }

  return polygons.map((poly) => ({
    type: 'Polygon',
    coordinates: poly.coordinates.map((ring) => {
      const pts = ring.slice(0, -1) // anel fechado: o último ponto repete o primeiro
      const n = pts.length
      if (n < 4) return ring
      const breaks: number[] = []
      for (let i = 0; i < n; i++) {
        const before = edgeOwners(pts[(i - 1 + n) % n], pts[i])
        const after = edgeOwners(pts[i], pts[(i + 1) % n])
        if (before !== after) breaks.push(i)
      }
      // Poucas quebras (ex.: enclave): fixa os vértices de menor e maior
      // coordenada, que são os mesmos para os dois polígonos da borda.
      if (breaks.length < 2) {
        const keys = pts.map(pointKey)
        const min = keys.indexOf([...keys].sort()[0])
        const max = keys.indexOf([...keys].sort()[n - 1])
        breaks.push(min, max)
        breaks.splice(0, breaks.length, ...[...new Set(breaks)].sort((a, b) => a - b))
      }
      const out: Position[] = []
      for (let b = 0; b < breaks.length; b++) {
        const start = breaks[b]
        const end = breaks[(b + 1) % breaks.length]
        const arc: Position[] = []
        for (let i = start; ; i = (i + 1) % n) {
          arc.push(pts[i])
          if (i === end && arc.length > 1) break
        }
        out.push(...simplifyArc(arc).slice(0, -1))
      }
      out.push(out[0])
      return out
    }),
  }))
}
