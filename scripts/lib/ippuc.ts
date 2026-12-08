/**
 * Base geográfica do IPPUC (https://ippuc.org.br/geodownloads/geo.htm):
 *  - "Eixos de rua": cada feature é um trecho de via (entre numerações), com
 *    código da via (CODVIA), nome abreviado (NMVIA) e bairro de cada lado
 *    (BAIRRO_E / BAIRRO_D).
 *  - "Divisa de Bairros": polígonos dos 75 bairros.
 *
 * Os shapefiles vêm em SIRGAS 2000 / UTM 22S (EPSG:31982) e em Windows-1252
 * (apesar do .cpg dizer UTF-8). Se não existirem localmente, são baixados.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import proj4 from 'proj4'
import shapefile from 'shapefile'
import type { Feature, Geometry, Position } from 'geojson'
import { bairroKey, titleCase } from './nomes.ts'

const DOWNLOADS = {
  eixo: { url: 'https://ippuc.org.br/geodownloads/SHAPES_SIRGAS/EIXO_RUA_SIRGAS.zip', shp: 'EIXO_RUA' },
  bairros: { url: 'https://ippuc.org.br/geodownloads/SHAPES_SIRGAS/DIVISA_DE_BAIRROS_SIRGAS.zip', shp: 'DIVISA_DE_BAIRROS' },
} as const

const toWgs84 = proj4('+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs', 'WGS84')

export interface StreetPiece {
  codvia: string
  /** Nome atual (NMVIA). */
  names: string[]
  /** Nomes antigos (NMVIA_ANT), usados só como último recurso. */
  oldNames: string[]
  bairroKeys: string[]
  /** Linhas em UTM (metros). */
  lines: Position[][]
}

export interface Bairro {
  key: string
  nome: string
  geometry: Geometry
}

async function ensureShapefile(dir: string, which: keyof typeof DOWNLOADS): Promise<string> {
  const { url, shp } = DOWNLOADS[which]
  const target = join(dir, which)
  const base = join(target, shp)
  if (existsSync(base + '.shp')) return base

  console.log(`Baixando ${url} ...`)
  mkdirSync(target, { recursive: true })
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Falha ao baixar ${url}: HTTP ${res.status}`)
  const zip = join(dir, `${which}.zip`)
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()))
  execFileSync('unzip', ['-o', '-q', zip, '-d', target])
  if (!existsSync(base + '.shp')) throw new Error(`${shp}.shp não encontrado em ${zip}`)
  return base
}

async function readShapefile(base: string) {
  const source = await shapefile.open(base + '.shp', base + '.dbf', { encoding: 'windows-1252' })
  const features: Feature[] = []
  for (;;) {
    const r = await source.read()
    if (r.done) break
    features.push(r.value)
  }
  return features
}

export async function loadStreets(dir: string): Promise<StreetPiece[]> {
  const features = await readShapefile(await ensureShapefile(dir, 'eixo'))
  const pieces: StreetPiece[] = []
  for (const f of features) {
    const p = f.properties ?? {}
    const g = f.geometry
    if (!p.CODVIA || !g) continue
    // Vias projetadas que não existem no terreno.
    if (/NAO IMPLANTADA/.test(String(p.STATUS ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, ''))) continue
    const lines =
      g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
    if (!lines.length) continue
    pieces.push({
      codvia: String(p.CODVIA).trim(),
      names: nonEmpty(p.NMVIA),
      oldNames: nonEmpty(p.NMVIA_ANT),
      bairroKeys: [...new Set([p.BAIRRO_E, p.BAIRRO_D].filter(Boolean).map((b: string) => bairroKey(b)))],
      lines,
    })
  }
  return pieces
}

export async function loadBairros(dir: string): Promise<Bairro[]> {
  const features = await readShapefile(await ensureShapefile(dir, 'bairros'))
  return features
    .filter((f) => f.geometry && f.properties?.NOME)
    .map((f) => ({
      key: bairroKey(f.properties!.NOME),
      nome: titleCase(String(f.properties!.NOME).trim()),
      geometry: projectGeometry(f.geometry),
    }))
}

function nonEmpty(value: unknown): string[] {
  return typeof value === 'string' && value.trim() !== '' ? [value.trim()] : []
}

/** Comprimento em metros (coordenadas UTM). */
export function lengthMeters(lines: Position[][]): number {
  let total = 0
  for (const line of lines)
    for (let i = 1; i < line.length; i++)
      total += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])
  return total
}

/** Coordenada manual em longitude/latitude → UTM do cadastro. */
export function positionInMeters(lngLat: [number, number]): Position {
  return toWgs84.inverse(lngLat)
}

/** UTM → WGS84, arredondado em 5 casas (~1 m). */
export function projectPosition(p: Position): Position {
  const [lng, lat] = toWgs84.forward([p[0], p[1]])
  return [round5(lng), round5(lat)]
}

function round5(n: number): number {
  return Math.round(n * 1e5) / 1e5
}

function projectGeometry(g: Geometry): Geometry {
  switch (g.type) {
    case 'Polygon':
      return { type: 'Polygon', coordinates: g.coordinates.map((r) => r.map(projectPosition)) }
    case 'MultiPolygon':
      return { type: 'MultiPolygon', coordinates: g.coordinates.map((p) => p.map((r) => r.map(projectPosition))) }
    default:
      throw new Error(`Geometria de bairro inesperada: ${g.type}`)
  }
}
