import type { LngLatBoundsLike } from 'maplibre-gl'

export type Theme = 'light' | 'dark'

/** Centro aproximado de Curitiba (Praça Tiradentes). [lng, lat] */
export const CURITIBA_CENTER: [number, number] = [-49.2713, -25.4296]
export const DEFAULT_ZOOM = 11.6

/** Limite de navegação: região metropolitana com folga. */
export const MAX_BOUNDS: LngLatBoundsLike = [
  [-49.75, -25.85],
  [-48.85, -25.05],
]

/**
 * Basemaps vetoriais do OpenFreeMap (https://openfreemap.org): open source,
 * sem chave de API e sem limite de visualizações/requisições.
 * Dados © OpenStreetMap (atribuição já incluída pelo estilo).
 *
 * Para independência total no futuro, o mesmo stack pode ser auto-hospedado:
 * basta trocar estas URLs pelas do seu servidor.
 */
export const BASEMAP_STYLES: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

/**
 * Escala de intensidade dos trechos e bairros (do percentil mais baixo ao mais
 * alto), no estilo "trânsito pesado". No escuro, o topo é mais claro para
 * manter contraste com o fundo.
 */
export const HEAT_COLORS: Record<Theme, readonly [string, string, string, string]> = {
  light: ['#F2C94C', '#F2994A', '#E5484D', '#8E1B3A'],
  dark: ['#D9B83F', '#F2994A', '#FF5A5F', '#FF2D78'],
}

/** Cor do contorno do trecho selecionado. */
export const SELECTION_COLOR: Record<Theme, string> = {
  light: '#111214',
  dark: '#ffffff',
}

/**
 * Comprimento somado a cada trecho no cálculo da taxa (ocorrências / km), para
 * que trechos curtíssimos com 1 ou 2 registros não dominem a escala.
 */
export const RATE_SMOOTHING_KM = 0.2

export const THEME_COLOR: Record<Theme, string> = {
  light: '#f4f3ef',
  dark: '#0e0f12',
}
