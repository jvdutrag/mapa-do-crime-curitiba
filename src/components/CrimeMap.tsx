import { useEffect, useLayoutEffect, useRef } from 'react'
import { Map as MapLibreMap, Popup, type MapGeoJSONFeature, type PointLike } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../lib/maplibreWorker'

import { BASEMAP_STYLES, CURITIBA_CENTER, DEFAULT_ZOOM, MAX_BOUNDS, type Theme } from '../config/map'
import type { BairroSummary } from '../types/crime'
import { segmentBairroId } from '../data/loadCrimes'
import { pointInPolygon } from '../lib/geometry'
import type { Intensity } from '../lib/intensity'
import {
  BAIRROS_FILL_LAYER, SEGMENTS_LAYER, addCrimeLayers, applyIntensity, setFocus, setFocusBairro, setHover, setSelection, type LayerState,
} from '../lib/mapLayers'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { MapControls } from './MapControls'
import './CrimeMap.css'

/** Trecho(s) escolhido(s) no clique. Uma rua na divisa tem um trecho em cada bairro. */
export interface SegmentSelection {
  ids: string[]
  name: string
}

/** Bairro em foco. `shape` chega um instante depois (arquivo de bairros). */
export interface BairroFocus {
  id: string
  shape: GeoJSON.Polygon | null
}

interface Props {
  theme: Theme
  intensity: Intensity | null
  bairros: ReadonlyMap<string, BairroSummary> | null
  selectedIds: readonly string[]
  focus: BairroFocus | null
  /** `null` = clique fora de um trecho com ocorrência. */
  onSelect: (selection: SegmentSelection | null) => void
  /** Liga o foco num bairro, ou sai dele (`null`). */
  onFocusBairro: (bairroId: string | null) => void
  onToggleTheme: () => void
}

/** Tolerância de clique em px: facilita acertar a linha no touch. */
const HIT_PADDING = 12
/**
 * Faixa em px do lado de fora do bairro em foco em que o clique não troca de
 * bairro: errar por pouco uma rua da divisa não deve tirar a pessoa do bairro.
 */
const BORDER_MARGIN = 25
const BORDER_PROBES = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)])

export function CrimeMap({ theme, intensity, bairros, selectedIds, focus, onSelect, onFocusBairro, onToggleTheme }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const reducedMotion = usePrefersReducedMotion()

  // Estado mais recente acessível pelos handlers do mapa (registrados uma única vez).
  const focusId = focus?.id ?? null
  const focusShape = focus?.shape ?? null
  const stateRef = useRef<LayerState>({ theme, intensity, selectedIds, focusId, focusShape })
  const bairrosRef = useRef(bairros)
  const focusRef = useRef(focus)
  const onSelectRef = useRef(onSelect)
  const onFocusRef = useRef(onFocusBairro)
  const reducedMotionRef = useRef(reducedMotion)
  useLayoutEffect(() => {
    stateRef.current = { theme, intensity, selectedIds, focusId, focusShape }
    bairrosRef.current = bairros
    focusRef.current = focus
    onSelectRef.current = onSelect
    onFocusRef.current = onFocusBairro
    reducedMotionRef.current = reducedMotion
  })

  // Inicialização (uma vez).
  useEffect(() => {
    const map = new MapLibreMap({
      container: containerRef.current!,
      style: BASEMAP_STYLES[stateRef.current.theme],
      center: CURITIBA_CENTER,
      zoom: DEFAULT_ZOOM,
      minZoom: 9.5,
      maxZoom: 18,
      maxBounds: MAX_BOUNDS,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: false,
    })
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    mapRef.current = map

    // O MapLibre abre os créditos compactos quando o primeiro estilo chega. Eles
    // começam fechados e só abrem no clique. O listener roda depois do controle,
    // que se registrou no construtor; trocar de tema não reabre (já é compacto).
    const fecharCreditos = () => {
      const creditos = map.getContainer().querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')
      if (!creditos) return
      creditos.classList.remove('maplibregl-compact-show')
      map.off('styledata', fecharCreditos)
    }
    map.on('styledata', fecharCreditos)

    map.on('style.load', () => addCrimeLayers(map, stateRef.current))

    const bairroName = (id: string) => bairrosRef.current?.get(id)?.name ?? id

    /**
     * O que está sob o ponteiro. Só considera itens com ocorrência no filtro.
     *  - Com foco: trecho de rua do bairro em foco sob o ponteiro (só as ruas
     *    dele são desenhadas). Vem antes do teste do contorno, senão uma rua na
     *    divisa só seria clicável pela metade de dentro.
     *  - Logo fora do bairro em foco (até `BORDER_MARGIN`): "border", o clique não faz nada.
     *  - Sem foco, ou fora do bairro em foco: outro bairro (clique liga o foco nele).
     *  - Fora de qualquer bairro, com foco: "outside" (clique sai do foco).
     */
    const hitTest = (point: { x: number; y: number }, lngLat: { lng: number; lat: number }) => {
      const intensity = stateRef.current.intensity
      if (!intensity) return null
      const focus = focusRef.current

      if (focus && map.getLayer(SEGMENTS_LAYER)) {
        const { x, y } = point
        const nearest = map
          .queryRenderedFeatures([[x - HIT_PADDING, y - HIT_PADDING], [x + HIT_PADDING, y + HIT_PADDING]], { layers: [SEGMENTS_LAYER] })
          .filter((f) => intensity.segments.has(String(f.properties.s)) && segmentBairroId(String(f.properties.s)) === focus.id)
          .map((f) => ({ f, d: screenDistance(map, f, point) }))
          .sort((a, b) => a.d - b.d)[0]
        if (nearest) return { kind: 'segment' as const, ids: [String(nearest.f.properties.s)], name: String(nearest.f.properties.n) }
        const shape = focus.shape
        if (!shape || pointInPolygon([lngLat.lng, lngLat.lat], shape)) return null
        const nearBorder = BORDER_PROBES.some(([dx, dy]) => {
          const p = map.unproject([x + dx * BORDER_MARGIN, y + dy * BORDER_MARGIN])
          return pointInPolygon([p.lng, p.lat], shape)
        })
        if (nearBorder) return { kind: 'border' as const }
      }

      if (!map.getLayer(BAIRROS_FILL_LAYER)) return null
      const f = map.queryRenderedFeatures(point as PointLike, { layers: [BAIRROS_FILL_LAYER] })
        .find((b) => intensity.bairros.has(String(b.properties.id)) && String(b.properties.id) !== focus?.id)
      if (f) return { kind: 'bairro' as const, id: String(f.properties.id), name: String(f.properties.nome) }
      return focus ? { kind: 'outside' as const, name: bairroName(focus.id) } : null
    }

    // Dica sob o ponteiro: nome da rua/bairro, ou o que o clique faz.
    const tip = new Popup({ closeButton: false, closeOnClick: false, className: 'map-tip', offset: 12, maxWidth: '260px' })

    // Realce da rua sob o ponteiro (só troca o filtro quando a rua muda).
    let hovered = ''
    const hover = (id: string) => {
      if (id === hovered) return
      hovered = id
      setHover(map, id ? [id] : [])
    }
    // A troca de tema recria a camada de realce vazia.
    map.on('style.load', () => (hovered = ''))

    map.on('click', (e) => {
      tip.remove()
      const hit = hitTest(e.point, e.lngLat)
      if (hit?.kind === 'border') return
      if (hit?.kind === 'segment') return onSelectRef.current({ ids: hit.ids, name: hit.name })
      if (hit?.kind === 'bairro') onFocusRef.current(hit.id)
      if (hit?.kind === 'outside') onFocusRef.current(null)
      onSelectRef.current(null)
    })

    map.on('mousemove', (e) => {
      const hit = hitTest(e.point, e.lngLat)
      hover(hit?.kind === 'segment' ? hit.ids[0] : '')
      const active = hit && hit.kind !== 'border' ? hit : null
      map.getCanvas().style.cursor = active ? 'pointer' : ''
      if (!active) return void tip.remove()
      const text =
        active.kind === 'bairro' ? `${active.name} · clique para destacar`
        : active.kind === 'outside' ? `Clique para sair de ${active.name}`
        : active.name
      tip.setLngLat(e.lngLat).setText(text).addTo(map)
    })
    map.on('mouseout', () => {
      tip.remove()
      hover('')
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Troca de basemap. As camadas são recriadas no evento `style.load`.
  const appliedTheme = useRef(theme)
  useEffect(() => {
    if (theme === appliedTheme.current) return
    appliedTheme.current = theme
    mapRef.current?.setStyle(BASEMAP_STYLES[theme], { diff: false })
  }, [theme])

  // Os setters abaixo são no-op enquanto o estilo carrega (fonte/camada ainda
  // não existe); nesse caso `style.load` aplica o estado atual de stateRef.

  useEffect(() => {
    const map = mapRef.current
    if (map) applyIntensity(map, intensity)
  }, [intensity])

  useEffect(() => {
    const map = mapRef.current
    if (map) setSelection(map, selectedIds)
  }, [selectedIds])

  useEffect(() => {
    const map = mapRef.current
    if (map) setFocus(map, focusShape)
  }, [focusShape])

  useEffect(() => {
    const map = mapRef.current
    if (map) setFocusBairro(map, stateRef.current.theme, focusId)
  }, [focusId])

  // Ao focar um bairro, enquadra o bairro inteiro.
  useEffect(() => {
    const map = mapRef.current
    const bbox = focusId ? bairrosRef.current?.get(focusId)?.bbox : undefined
    const camera = map && bbox && map.cameraForBounds(bbox, { padding: 48, maxZoom: 15 })
    if (camera) map.easeTo({ ...camera, duration: reducedMotionRef.current ? 0 : 600 })
  }, [focusId])

  const animate = (fn: (map: MapLibreMap, duration: number) => void) => {
    if (mapRef.current) fn(mapRef.current, reducedMotion ? 0 : 400)
  }

  return (
    <div className="crime-map">
      <div ref={containerRef} className="crime-map__canvas" role="region" aria-label="Mapa de ocorrências em Curitiba" />
      <MapControls
        theme={theme}
        onToggleTheme={onToggleTheme}
        onZoomIn={() => animate((m, duration) => m.zoomIn({ duration }))}
        onZoomOut={() => animate((m, duration) => m.zoomOut({ duration }))}
        onReset={() => {
          onFocusBairro(null)
          animate((m, duration) => m.easeTo({ center: CURITIBA_CENTER, zoom: DEFAULT_ZOOM, duration: duration * 2 }))
        }}
      />
    </div>
  )
}

/** Distância em px do ponto até a linha da feature. */
function screenDistance(map: MapLibreMap, f: MapGeoJSONFeature, p: { x: number; y: number }): number {
  const g = f.geometry
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
  let best = Infinity
  for (const line of lines) {
    let prev = map.project(line[0] as [number, number])
    for (let i = 1; i < line.length; i++) {
      const cur = map.project(line[i] as [number, number])
      const dx = cur.x - prev.x
      const dy = cur.y - prev.y
      const len2 = dx * dx + dy * dy
      const t = len2 ? Math.max(0, Math.min(1, ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / len2)) : 0
      best = Math.min(best, Math.hypot(prev.x + t * dx - p.x, prev.y + t * dy - p.y))
      prev = cur
    }
  }
  return best
}
