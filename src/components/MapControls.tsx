import type { Theme } from '../config/map'
import { CrosshairIcon, MinusIcon, MoonIcon, PlusIcon, SunIcon } from './Icons'

interface Props {
  theme: Theme
  onToggleTheme: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
}

export function MapControls({ theme, onToggleTheme, onZoomIn, onZoomOut, onReset }: Props) {
  const nextLabel = theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'
  return (
    <div className="map-controls">
      <div className="control-group">
        <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={nextLabel} title={nextLabel}>
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
      </div>
      <div className="control-group" role="group" aria-label="Navegação do mapa">
        <button type="button" className="icon-btn" onClick={onZoomIn} aria-label="Aproximar" title="Aproximar">
          <PlusIcon />
        </button>
        <button type="button" className="icon-btn" onClick={onZoomOut} aria-label="Afastar" title="Afastar">
          <MinusIcon />
        </button>
        <button type="button" className="icon-btn" onClick={onReset} aria-label="Centralizar em Curitiba" title="Centralizar em Curitiba">
          <CrosshairIcon />
        </button>
      </div>
    </div>
  )
}
