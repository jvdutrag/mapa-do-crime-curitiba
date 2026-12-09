import { useId, useMemo, useState, type CSSProperties } from 'react'
import { CATEGORY_GROUPS, CRIME_CATEGORIES } from '../config/crimeCategories'
import { MAPEAMENTO_GMC } from '../lib/mapeamentoGmc'
import type { CrimeCategoryId } from '../types/crime'
import { formatNumber } from '../lib/format'
import { CheckAllIcon, ChevronIcon, CloseIcon, FilterIcon } from './Icons'
import { SourceCredit } from './SourceNote'
import { ViewSwitch, type View } from './ViewSwitch'
import { YearField } from './YearField'
import './FilterPanel.css'

interface Props {
  /** Ocorrências por categoria no período selecionado. */
  counts: Record<CrimeCategoryId, number>
  /** Registros com categoria (exibíveis) no período. */
  total: number
  visibleTypes: ReadonlySet<CrimeCategoryId>
  /** Anos disponíveis nos dados. */
  years: readonly number[]
  /** Ano selecionado; `null` = todo o período. */
  year: number | null
  /** Bairros disponíveis, em ordem alfabética. */
  bairros: readonly BairroOption[]
  /** Bairro em foco; `null` = cidade inteira. */
  bairroId: string | null
  /** Cores da escala de intensidade (da menor para a maior). */
  heatColors: readonly string[]
  loading: boolean
  /** Quando os arquivos do app foram gerados (ISO). */
  updatedAt?: string | null
  onToggleType: (id: CrimeCategoryId) => void
  onSetAll: (visible: boolean) => void
  onYearChange: (year: number | null) => void
  onBairroChange: (bairroId: string | null) => void
  onViewChange: (view: View) => void
}

function naturezasGmc(id: CrimeCategoryId): string {
  return MAPEAMENTO_GMC.filter((regra) => regra.categoria === id).map((regra) => regra.natureza).join(' · ')
}

export interface BairroOption {
  id: string
  name: string
}

const MOBILE_LAYOUT = '(max-width: 720px), (max-height: 540px) and (max-width: 960px)'

export function FilterPanel({
  counts, total, visibleTypes, years, year, bairros, bairroId, heatColors, loading, updatedAt,
  onToggleType, onSetAll, onYearChange, onBairroChange, onViewChange,
}: Props) {
  // No mobile o painel começa recolhido para não cobrir o mapa.
  const [open, setOpen] = useState(() => !window.matchMedia(MOBILE_LAYOUT).matches)
  function recolherNoMobile() {
    if (window.matchMedia(MOBILE_LAYOUT).matches) setOpen(false)
  }
  const bodyId = useId()
  const visibleTotal = CRIME_CATEGORIES.reduce((s, t) => s + (visibleTypes.has(t.id) ? counts[t.id] : 0), 0)
  const max = Math.max(1, ...CRIME_CATEGORIES.map((t) => counts[t.id]))
  const allOn = visibleTypes.size === CRIME_CATEGORIES.length
  // Do tipo com mais ocorrências no período para o com menos; os grupos também, pelo total.
  // O sort é estável: empatados (ex.: tudo 0 enquanto carrega) ficam na ordem da configuração.
  const groups = useMemo(() => {
    const byCount = [...CRIME_CATEGORIES].sort((a, b) => counts[b.id] - counts[a.id])
    return CATEGORY_GROUPS.map((g) => {
      const items = byCount.filter((c) => c.group === g.id)
      return { ...g, items, total: items.reduce((s, c) => s + counts[c.id], 0) }
    }).sort((a, b) => b.total - a.total)
  }, [counts])

  return (
    <section className="panel filter-panel" data-open={open} aria-labelledby="app-title">
      <header className="filter-panel__head">
        <div>
          <p className="eyebrow">Curitiba · PR</p>
          <h1 id="app-title" className="brand">
            Mapa do <em>Crime</em>
          </h1>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--ghost filter-panel__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={open ? 'Recolher filtros' : 'Mostrar filtros'}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <ChevronIcon className="rot-up" /> : <FilterIcon />}
          {!open && (visibleTypes.size < CRIME_CATEGORIES.length || bairroId) && (
            <span className="badge-dot" aria-hidden="true" />
          )}
        </button>
      </header>

      <div id={bodyId} className="filter-panel__body" hidden={!open}>
        <ViewSwitch view="mapa" onChange={(view) => {
          if (view === 'ranking') recolherNoMobile()
          onViewChange(view)
        }} />

        <div className="stat" aria-live="polite">
          <span className="stat__value tabular">{loading ? '—' : formatNumber(visibleTotal)}</span>
          <span className="stat__label">
            ocorrências
            {!loading && visibleTotal !== total && (
              <>
                {' visíveis'}
                <span className="muted"> de {formatNumber(total)}</span>
              </>
            )}
          </span>
        </div>

        <YearField years={years} year={year} onChange={onYearChange} />

        <label className="section-title" htmlFor={`${bodyId}-bairro`}>Bairro</label>
        <div className="select-field bairro-picker">
          <select
            id={`${bodyId}-bairro`}
            value={bairroId ?? ''}
            disabled={loading}
            onChange={(e) => {
              onBairroChange(e.target.value || null)
              recolherNoMobile()
            }}
          >
            <option value="">Todos os bairros</option>
            {bairros.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <ChevronIcon className="select-field__icon" />
        </div>

        <div className="section-head">
          <h2 className="section-title" id={`${bodyId}-types`}>Tipos de crimes</h2>
          {/* Com todos marcados, limpa; com qualquer outra seleção, marca todos. */}
          <button type="button" className="bulk-btn" onClick={() => onSetAll(!allOn)}>
            {allOn ? <><CloseIcon /> Limpar</> : <><CheckAllIcon /> Todos</>}
          </button>
        </div>

        <div className="type-groups" aria-labelledby={`${bodyId}-types`}>
          {groups.map((g) => (
            <div key={g.id} className="type-group" role="group" aria-labelledby={`${bodyId}-${g.id}`}>
              <h3 className="type-group__title" id={`${bodyId}-${g.id}`}>{g.label}</h3>
              <ul className="type-list">
                {g.items.map((c) => {
                  const active = visibleTypes.has(c.id)
                  const count = counts[c.id]
                  const description = `${c.note ? `${c.note}. ` : ''}Na Guarda Municipal, inclui: ${naturezasGmc(c.id)}`
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={c.note ? 'type-row type-row--note' : 'type-row'}
                        role="checkbox"
                        aria-checked={active}
                        aria-description={description}
                        title={description}
                        onClick={() => onToggleType(c.id)}
                        style={{ '--type-color': c.color } as CSSProperties}
                      >
                        <span className="type-row__swatch" aria-hidden="true" />
                        <span className="type-row__label">{c.label}</span>
                        <span className="type-row__count tabular">{loading ? '' : formatNumber(count)}</span>
                        {c.note && <span className="type-row__note" aria-hidden="true">{c.note}</span>}
                        <span className="type-row__bar" aria-hidden="true">
                          <span style={{ inlineSize: `${(count / max) * 100}%` }} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>

        <footer className="filter-panel__foot">
          <div className="legend">
            <span
              className="legend__bar"
              aria-hidden="true"
              style={{ background: `linear-gradient(to right, ${heatColors.join(', ')})` }}
            />
            <span className="legend__labels"><span>Menos</span><span>Mais ocorrências por km</span></span>
          </div>
          <p className="hint">
            Cada bairro é pintado pela quantidade de ocorrências por km de rua, comparada à dos demais no filtro atual.
            Escolha um bairro acima ou clique nele no mapa para ver as ruas dele, e clique numa rua para ver as ocorrências.
            Clique fora do bairro ou tecle Esc para voltar à cidade inteira.
          </p>
          <SourceCredit updatedAt={updatedAt} />
        </footer>
      </div>
    </section>
  )
}
