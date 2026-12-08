/** Utilitários geométricos simples em lng/lat. */

/** O ponto está dentro do polígono? Par-ímpar sobre todos os anéis (buracos inclusos). */
export function pointInPolygon([x, y]: [number, number], polygon: GeoJSON.Polygon): boolean {
  let inside = false
  for (const ring of polygon.coordinates) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

function signedArea(ring: GeoJSON.Position[]): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[i][0] - ring[j][0]) * (ring[i][1] + ring[j][1])
  return sum
}

/** Anel com a orientação pedida (`clockwise` no sentido da fórmula de `signedArea`). */
function oriented(ring: GeoJSON.Position[], clockwise: boolean): GeoJSON.Position[] {
  return signedArea(ring) > 0 === clockwise ? ring : [...ring].reverse()
}

const WORLD: GeoJSON.Position[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]

/**
 * Máscara que cobre tudo, exceto o polígono: o mundo com um furo no contorno
 * externo. Buracos do polígono (enclaves de outro bairro) continuam cobertos.
 * O MapLibre separa furos de contornos pela orientação do anel, por isso a
 * orientação é forçada.
 */
export function maskOutside(polygon: GeoJSON.Polygon): GeoJSON.MultiPolygon {
  const [outer, ...holes] = polygon.coordinates
  return {
    type: 'MultiPolygon',
    coordinates: [
      [oriented(WORLD, true), oriented(outer, false)],
      ...holes.map((h) => [oriented(h, true)]),
    ],
  }
}
