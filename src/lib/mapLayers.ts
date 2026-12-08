import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { HEAT_COLORS, SELECTION_COLOR, type Theme } from '../config/map'
import { dataUrl } from '../data/loadCrimes'
import { maskOutside } from './geometry'
import type { Intensity } from './intensity'

/**
 * Visualização "trânsito pesado": sem bairro em foco, só os bairros aparecem,
 * pintados conforme a intensidade de ocorrências. Com um bairro em foco, os
 * trechos de rua (via × bairro) DELE são pintados e o preenchimento dele some.
 *
 * - Duas fontes GeoJSON buscadas por URL, direto no worker do MapLibre. O
 *   `promoteId` usa o id do trecho/bairro como id da feature.
 * - A intensidade (0–1) vai em `feature-state`. Mudar filtro ou ano só troca
 *   os estados: não reenvia geometria nem refaz tiles.
 * - Itens sem estado (sem ocorrência no filtro) ficam transparentes.
 */

export const SEGMENTS_SOURCE = 'trechos'
export const BAIRROS_SOURCE = 'bairros'
export const SEGMENTS_LAYER = 'trechos-linha'
export const BAIRROS_FILL_LAYER = 'bairros-preenchimento'
const BAIRROS_LINE_LAYER = 'bairros-contorno'
const SELECTION_LAYER = 'trechos-selecao'
const HOVER_LAYER = 'trechos-hover'
const FOCUS_SOURCE = 'foco-bairro'
const FOCUS_MASK_LAYER = 'foco-mascara'
const FOCUS_LINE_LAYER = 'foco-contorno'

export interface LayerState {
  theme: Theme
  intensity: Intensity | null
  selectedIds: readonly string[]
  /** Bairro em foco: só as ruas dele aparecem. */
  focusId: string | null
  /** Contorno do bairro em foco: o resto do mapa escurece. */
  focusShape: GeoJSON.Polygon | null
}

const t: ExpressionSpecification = ['coalesce', ['feature-state', 't'], -1]
const tPos: ExpressionSpecification = ['max', t, 0]
const absent: ExpressionSpecification = ['<', t, 0]

function heatColor(theme: Theme): ExpressionSpecification {
  const [c0, c1, c2, c3] = HEAT_COLORS[theme]
  return ['interpolate', ['linear'], tPos, 0, c0, 0.5, c1, 0.85, c2, 1, c3]
}

/** Largura do trecho: cresce com o zoom e, um pouco, com a intensidade. */
const segmentWidth = (extra = 0): ExpressionSpecification => [
  'interpolate', ['exponential', 1.6], ['zoom'],
  10, ['+', 0.7 + extra, ['*', tPos, 1]],
  13, ['+', 1.6 + extra, ['*', tPos, 1.8]],
  16, ['+', 4 + extra, ['*', tPos, 3.5]],
  18, ['+', 8 + extra, ['*', tPos, 6]],
]

/** (Re)cria fontes e camadas. Chamado a cada `style.load` (inclui troca de tema). */
export function addCrimeLayers(map: MapLibreMap, state: LayerState) {
  // As camadas ficam acima das vias e abaixo dos rótulos do basemap: nomes de
  // rua continuam legíveis. Alguns estilos (o escuro) têm rótulos no meio das
  // camadas de vias, então usa o primeiro rótulo DEPOIS da última linha/área.
  const layers = map.getStyle().layers
  const lastShape = layers.findLastIndex((l) => l.type !== 'symbol')
  const beforeId = layers.slice(lastShape + 1).find((l) => l.type === 'symbol')?.id

  if (!map.getSource(BAIRROS_SOURCE)) {
    map.addSource(BAIRROS_SOURCE, { type: 'geojson', data: dataUrl('bairros.geo.json'), promoteId: 'id' })
  }
  if (!map.getSource(SEGMENTS_SOURCE)) {
    map.addSource(SEGMENTS_SOURCE, { type: 'geojson', data: dataUrl('trechos.geo.json'), promoteId: 's' })
  }

  map.addLayer({
    id: BAIRROS_FILL_LAYER,
    type: 'fill',
    source: BAIRROS_SOURCE,
    paint: {
      'fill-color': heatColor(state.theme),
      'fill-opacity': bairroFillOpacity(state.theme, state.focusId),
    },
  }, beforeId)
  map.addLayer({
    id: BAIRROS_LINE_LAYER,
    type: 'line',
    source: BAIRROS_SOURCE,
    paint: {
      'line-color': state.theme === 'dark' ? '#ffffff' : '#15171b',
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.22, 14, 0.1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 15, 1.2],
    },
  }, beforeId)

  // Foco no bairro: escurece tudo fora dele. Fica ABAIXO das ruas: as da divisa
  // têm o mesmo traçado do contorno e ficariam meio cobertas pela máscara.
  if (!map.getSource(FOCUS_SOURCE)) map.addSource(FOCUS_SOURCE, { type: 'geojson', data: focusData(state.focusShape) })
  map.addLayer({
    id: FOCUS_MASK_LAYER,
    type: 'fill',
    source: FOCUS_SOURCE,
    paint: { 'fill-color': '#0b0c0f', 'fill-opacity': state.theme === 'dark' ? 0.6 : 0.38 },
  }, beforeId)
  map.addLayer({
    id: FOCUS_LINE_LAYER,
    type: 'line',
    source: FOCUS_SOURCE,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': SELECTION_COLOR[state.theme], 'line-width': 2, 'line-opacity': 0.75 },
  }, beforeId)

  map.addLayer({
    id: HOVER_LAYER,
    type: 'line',
    source: SEGMENTS_SOURCE,
    filter: selectionFilter([]),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': SELECTION_COLOR[state.theme],
      'line-width': segmentWidth(4),
      'line-opacity': 0.4,
    },
  }, beforeId)
  map.addLayer({
    id: SELECTION_LAYER,
    type: 'line',
    source: SEGMENTS_SOURCE,
    filter: selectionFilter(state.selectedIds),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': SELECTION_COLOR[state.theme],
      'line-width': segmentWidth(5),
      'line-opacity': 0.9,
    },
  }, beforeId)
  map.addLayer({
    id: SEGMENTS_LAYER,
    type: 'line',
    source: SEGMENTS_SOURCE,
    filter: segmentsFilter(state.focusId),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': heatColor(state.theme),
      'line-width': segmentWidth(),
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, ['case', absent, 0, 0.65], 13, ['case', absent, 0, 0.95]],
    },
  }, beforeId)

  applyIntensity(map, state.intensity)
}

function focusData(shape: GeoJSON.Polygon | null): GeoJSON.Feature | GeoJSON.FeatureCollection {
  return shape
    ? { type: 'Feature', geometry: maskOutside(shape), properties: {} }
    : { type: 'FeatureCollection', features: [] }
}

/** Liga/desliga a máscara em volta do bairro em foco. No-op sem a fonte. */
export function setFocus(map: MapLibreMap, shape: GeoJSON.Polygon | null) {
  map.getSource<GeoJSONSource>(FOCUS_SOURCE)?.setData(focusData(shape))
}

/** Mostra só as ruas do bairro em foco (nenhuma sem foco). No-op sem as camadas. */
export function setFocusBairro(map: MapLibreMap, theme: Theme, focusId: string | null) {
  if (map.getLayer(SEGMENTS_LAYER)) map.setFilter(SEGMENTS_LAYER, segmentsFilter(focusId))
  if (map.getLayer(BAIRROS_FILL_LAYER)) map.setPaintProperty(BAIRROS_FILL_LAYER, 'fill-opacity', bairroFillOpacity(theme, focusId))
}

/** O id do trecho é "<CODVIA>@<bairro>": compara o sufixo. */
function segmentsFilter(focusId: string | null): ExpressionSpecification {
  if (!focusId) return ['boolean', false]
  const suffix = `@${focusId}`
  const s: ExpressionSpecification = ['get', 's']
  return ['==', ['slice', s, ['max', 0, ['-', ['length', s], suffix.length]]], suffix]
}

/** O bairro em foco fica sem preenchimento, para as ruas aparecerem; os demais seguem pintados (sob a máscara). */
function bairroFillOpacity(theme: Theme, focusId: string | null): ExpressionSpecification {
  const base = theme === 'dark' ? 0.4 : 0.45
  const value = (opacity: number): ExpressionSpecification =>
    ['case', absent, 0, ['==', ['get', 'id'], focusId ?? ''], 0, opacity]
  return ['interpolate', ['linear'], ['zoom'], 10, value(base), 14, value(base * 0.75)]
}

/** Grava a intensidade de cada trecho e bairro em `feature-state`. No-op sem as fontes. */
export function applyIntensity(map: MapLibreMap, intensity: Intensity | null) {
  for (const [source, values] of [
    [SEGMENTS_SOURCE, intensity?.segments],
    [BAIRROS_SOURCE, intensity?.bairros],
  ] as const) {
    if (!map.getSource(source)) continue
    map.removeFeatureState({ source })
    if (values) for (const [id, value] of values) map.setFeatureState({ source, id }, { t: value })
  }
}

function selectionFilter(ids: readonly string[]): ExpressionSpecification {
  return ['in', ['get', 's'], ['literal', ids]]
}

export function setSelection(map: MapLibreMap, ids: readonly string[]) {
  if (map.getLayer(SELECTION_LAYER)) map.setFilter(SELECTION_LAYER, selectionFilter(ids))
}

/** Rua sob o ponteiro, realçada antes do clique. No-op sem a camada. */
export function setHover(map: MapLibreMap, ids: readonly string[]) {
  if (map.getLayer(HOVER_LAYER)) map.setFilter(HOVER_LAYER, selectionFilter(ids))
}
