import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CATEGORY_BY_ID, CATEGORY_IDS, CRIME_CATEGORIES, DEFAULT_CATEGORY_IDS } from '../config/crimeCategories'
import { RATE_SMOOTHING_KM, type Theme } from '../config/map'
import { loadSegmentNames, segmentBairroId } from '../data/loadCrimes'
import { countsByCategory, sumCounts, type CountFilter } from '../lib/intensity'
import { formatDecimal, formatNumber } from '../lib/format'
import type { Counts, CrimeCategoryId, DataSummary } from '../types/crime'
import { ChevronIcon, MoonIcon, PinIcon, SunIcon } from './Icons'
import { SourceCredit } from './SourceNote'
import { ViewSwitch, type View } from './ViewSwitch'
import { YearField } from './YearField'
import './BairroRanking.css'

interface Props {
  summary: DataSummary | null
  /** Ano selecionado; `null` = todo o período. Compartilhado com o mapa. */
  year: number | null
  /** Tipos de crime visíveis. Compartilhado com o mapa. */
  visibleTypes: ReadonlySet<CrimeCategoryId>
  /** Filtro de contagem do mapa (tipos visíveis + ano). */
  filter: CountFilter
  onTypesChange: (types: ReadonlySet<CrimeCategoryId>) => void
  /** Bairro aberto no ranking de ruas; `null` = ranking de bairros. */
  bairroId: string | null
  theme: Theme
  onYearChange: (year: number | null) => void
  onBairroChange: (bairroId: string | null) => void
  /** Abre o bairro no mapa. */
  onOpenBairro: (bairroId: string) => void
  /** Abre o trecho no mapa, com os detalhes. */
  onOpenStreet: (bairroId: string, segmentId: string, name: string) => void
  onViewChange: (view: View) => void
  onToggleTheme: () => void
}

type Sort = 'total' | 'km'
type BairroTab = 'ruas' | 'crimes'

interface Row {
  id: string
  name: string
  total: number
  perKm: number | null
  /** Valor usado na ordenação "por km". */
  rateKey: number
  top: CrimeCategoryId | null
}

const STREET_PAGE = 20

export function BairroRanking({
  summary, year, visibleTypes, filter, bairroId, theme,
  onTypesChange, onYearChange, onBairroChange, onOpenBairro, onOpenStreet, onViewChange, onToggleTheme,
}: Props) {
  const [sort, setSort] = useState<Sort>('total')
  const [tab, setTab] = useState<BairroTab>('crimes')
  const [names, setNames] = useState<Map<string, string> | null>(null)
  const [namesError, setNamesError] = useState(false)
  const [shown, setShown] = useState(STREET_PAGE)
  const rootRef = useRef<HTMLElement>(null)
  const typeSelectId = useId()
  const years = summary?.years ?? NO_YEARS
  const bairro = bairroId ? summary?.bairros.get(bairroId) : undefined

  // O seletor mostra um tipo só ou "todos"; outras combinações vêm do painel do mapa.
  const allTypes = visibleTypes.size === CATEGORY_IDS.length
  const defaultTypes = visibleTypes.size === DEFAULT_CATEGORY_IDS.length && DEFAULT_CATEGORY_IDS.every((id) => visibleTypes.has(id))
  const singleType = visibleTypes.size === 1 ? [...visibleTypes][0] : null
  const typeValue = allTypes ? '' : defaultTypes ? DEFAULT : singleType ?? (visibleTypes.size === 0 ? NONE : MIXED)

  useEffect(() => {
    if (!bairroId || names) return
    let cancelled = false
    loadSegmentNames()
      .then((n) => !cancelled && setNames(n))
      .catch((err) => {
        console.error(err)
        if (!cancelled) setNamesError(true)
      })
    return () => {
      cancelled = true
    }
  }, [bairroId, names])

  // Ao trocar de lista, volta ao topo e à primeira página.
  const [prevBairro, setPrevBairro] = useState(bairroId)
  if (prevBairro !== bairroId) {
    setPrevBairro(bairroId)
    setShown(STREET_PAGE)
    setTab('crimes')
  }
  useEffect(() => {
    rootRef.current?.scrollTo({ top: 0 })
  }, [bairroId])

  const bairroRows = useMemo<Row[]>(() => {
    if (!summary) return []
    const out = [...summary.bairros].map(([id, b]) => makeRow(id, b.name, b.counts, filter, b.streetKm || null))
    return sortRows(out, sort)
  }, [summary, filter, sort])

  const streetRows = useMemo<Row[]>(() => {
    if (!summary || !bairroId || !names) return []
    const out: Row[] = []
    for (const [id, seg] of summary.segments) {
      if (segmentBairroId(id) !== bairroId) continue
      const row = makeRow(id, names.get(id) || 'Via sem nome', seg.counts, filter, seg.lengthM / 1000)
      if (!row.total) continue
      // Na ordenação por km, trechos curtos ganham comprimento extra (como na cor do mapa):
      // senão um trecho de 30 m com uma ocorrência lideraria a lista.
      row.rateKey = row.total / (seg.lengthM / 1000 + RATE_SMOOTHING_KM)
      out.push(row)
    }
    return sortRows(out, sort)
  }, [summary, bairroId, names, filter, sort])

  const crimeRows = useMemo(() => {
    if (!bairro) return []
    const byCat = countsByCategory(bairro.counts, filter.yearIndex, CATEGORY_IDS.length)
    return CATEGORY_IDS
      .map((id, i) => ({ id, n: filter.visible[i] ? byCat[i] : 0 }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n || CATEGORY_BY_ID[a.id].label.localeCompare(CATEGORY_BY_ID[b.id].label, 'pt-BR'))
  }, [bairro, filter])

  const typeLabel = allTypes ? '' : singleType ? ` de ${CATEGORY_BY_ID[singleType].label.toLowerCase()}` : ' dos tipos selecionados'
  const periodLabel = year === null ? 'em todo o período' : `em ${year}`
  const themeLabel = theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'
  const cityTotal = bairroRows.reduce((s, r) => s + r.total, 0)
  const bairroTotal = bairro ? sumCounts(bairro.counts, filter) : 0
  const streetsTotal = streetRows.reduce((s, r) => s + r.total, 0)

  return (
    <section ref={rootRef} className="ranking" aria-labelledby="ranking-title">
      <div className="ranking__inner">
        <header className="ranking__head">
          <div>
            <p className="eyebrow">Curitiba · PR</p>
            <h1 id="ranking-title" className="brand">
              {bairro && tab === 'crimes' ? <>Crimes mais <em>frequentes</em></>
                : bairro ? <>Ruas mais <em>perigosas</em></>
                : <>Bairros mais <em>perigosos</em></>}
            </h1>
          </div>
          <button type="button" className="icon-btn icon-btn--ghost" onClick={onToggleTheme} aria-label={themeLabel} title={themeLabel}>
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </header>

        <ViewSwitch view="ranking" onChange={onViewChange} />

        <div className="ranking__controls">
          <YearField years={years} year={year} onChange={onYearChange} />

          {!bairro && (
            <RankingFilters
              typeSelectId={typeSelectId}
              typeValue={typeValue}
              visibleCount={visibleTypes.size}
              sort={sort}
              onTypesChange={onTypesChange}
              onSort={setSort}
            />
          )}
        </div>

        {bairro && bairroId ? (
          <>
            <div className="ranking__bairro">
              <button type="button" className="text-btn ranking__back" onClick={() => onBairroChange(null)}>
                <ChevronIcon className="rot-180" /> Todos os bairros
              </button>
              <div className="ranking__bairro-head">
                <h2 className="ranking__bairro-name">{bairro.name}</h2>
                <button type="button" className="bulk-btn" onClick={() => onOpenBairro(bairroId)}>
                  <PinIcon /> Ver no mapa
                </button>
              </div>
            </div>

            <div className="ranking__tabs" role="tablist" aria-label="Detalhe do bairro">
              {BAIRRO_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  className="ranking__tabs-btn"
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'ruas' && (
            <RankingFilters
              typeSelectId={typeSelectId}
              typeValue={typeValue}
              visibleCount={visibleTypes.size}
              sort={sort}
              onTypesChange={onTypesChange}
              onSort={setSort}
            />
            )}

            <p className="ranking__summary" aria-live="polite">
              <strong className="tabular">{formatNumber(bairroTotal)}</strong> ocorrências{typeLabel} {periodLabel}
              {tab === 'ruas' && names && <>, em {formatNumber(streetRows.length)} ruas</>}
              {tab === 'crimes' && crimeRows.length > 0 && <>, em {formatNumber(crimeRows.length)} tipos</>}.
            </p>

            {tab === 'crimes' && (
              crimeRows.length === 0 ? (
                <p className="ranking__status">Nenhuma ocorrência nos tipos e no período selecionados.</p>
              ) : (
                <>
                  <ol className="ranking__list">
                    {crimeRows.map((c, i) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="rank-row rank-row--crime"
                          style={{ '--type-color': CATEGORY_BY_ID[c.id].color } as CSSProperties}
                          title={`Ver as ruas com mais ${CATEGORY_BY_ID[c.id].label.toLowerCase()}`}
                          onClick={() => {
                            onTypesChange(new Set([c.id]))
                            setTab('ruas')
                          }}
                        >
                          <span className="rank-row__pos tabular">{i + 1}</span>
                          <span className="rank-row__name">
                            <span className="rank-row__dot" aria-hidden="true" />
                            {CATEGORY_BY_ID[c.id].label}
                          </span>
                          <span className="rank-row__total tabular">
                            {formatNumber(c.n)}
                            <span className="sr-only"> ocorrências</span>
                          </span>
                          <span className="rank-row__rate tabular">
                            {formatDecimal((c.n / bairroTotal) * 100)}
                            <span className="rank-row__unit">%</span>
                          </span>
                          <span className="rank-row__bar" aria-hidden="true">
                            <span style={{ inlineSize: `${(c.n / crimeRows[0].n) * 100}%` }} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  <p className="hint ranking__note">
                    Clique num crime para ver as ruas do bairro onde ele mais ocorre.
                  </p>
                </>
              )
            )}

            {tab === 'ruas' && (
              <p className="source-scope">
                Ruas só com registros da Guarda Municipal de Curitiba. Não inclui Polícia Militar nem Polícia Civil
                (SESP-PR), que não informam a rua e entram apenas no total do bairro.
              </p>
            )}

            {tab === 'ruas' && (namesError ? (
              <p className="ranking__status ranking__status--error" role="alert">Não foi possível carregar as ruas.</p>
            ) : !names ? (
              <p className="ranking__status" role="status"><span className="spinner" aria-hidden="true" /> Carregando ruas…</p>
            ) : streetRows.length === 0 ? (
              <p className="ranking__status">Nenhuma ocorrência com rua identificada no filtro atual.</p>
            ) : (
              <>
                <RankList
                  rows={streetRows.slice(0, shown)}
                  sort={sort}
                  showTop={!singleType}
                  max={maxOf(streetRows, sort)}
                  actionLabel={(r) => `Ver ${r.name} no mapa`}
                  onPick={(r) => onOpenStreet(bairroId, r.id, r.name)}
                />
                {streetRows.length > shown && (
                  <button type="button" className="more-btn" onClick={() => setShown((s) => s + STREET_PAGE)}>
                    Mostrar mais ({formatNumber(streetRows.length - shown)} restantes)
                  </button>
                )}
              </>
            ))}

            {tab === 'ruas' && names && bairroTotal > streetsTotal && (
              <p className="hint ranking__note">
                {formatNumber(bairroTotal - streetsTotal)} ocorrências do bairro não têm a rua identificada na fonte e
                ficam fora desta lista. Elas entram na cor do bairro; abra o bairro no mapa para vê-las.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="ranking__summary" aria-live="polite">
              {summary ? (
                <>
                  <strong className="tabular">{formatNumber(cityTotal)}</strong> ocorrências{typeLabel} {periodLabel},
                  em {formatNumber(bairroRows.length)} bairros.
                </>
              ) : (
                <span className="muted">Carregando…</span>
              )}
            </p>

            <RankList
              rows={bairroRows}
              sort={sort}
              showTop={!singleType}
              max={maxOf(bairroRows, sort)}
              actionLabel={(r) => `Ver as ruas de ${r.name}`}
              onPick={(r) => onBairroChange(r.id)}
            />

            <p className="hint ranking__note">
              O total favorece bairros grandes; a taxa por km de rua compensa o tamanho do bairro. Inclui ocorrências
              cujo endereço não foi localizado no mapa. Clique num bairro para ver as ruas mais perigosas dele.
            </p>
          </>
        )}

        <SourceCredit className="ranking__source" updatedAt={summary?.generatedAt} />
      </div>
    </section>
  )
}

interface RankListProps {
  rows: readonly Row[]
  sort: Sort
  showTop: boolean
  max: number
  actionLabel: (row: Row) => string
  onPick: (row: Row) => void
}

function RankList({ rows, sort, showTop, max, actionLabel, onPick }: RankListProps) {
  return (
    <ol className="ranking__list">
      {rows.map((r, i) => {
        const value = barValue(r, sort)
        const color = r.top ? CATEGORY_BY_ID[r.top].color : undefined
        return (
          <li key={r.id}>
            <button
              type="button"
              className="rank-row"
              onClick={() => onPick(r)}
              title={actionLabel(r)}
              style={color ? ({ '--type-color': color } as CSSProperties) : undefined}
            >
              <span className="rank-row__pos tabular">{i + 1}</span>
              <span className="rank-row__name">{r.name}</span>
              <span className="rank-row__total tabular">
                {formatNumber(r.total)}
                <span className="sr-only"> ocorrências</span>
              </span>
              <span className="rank-row__rate tabular">
                {r.perKm === null ? '—' : formatDecimal(r.perKm)}
                <span className="rank-row__unit"> /km</span>
              </span>
              <span className="rank-row__bar" aria-hidden="true">
                <span style={{ inlineSize: `${(value / max) * 100}%` }} />
              </span>
              {r.top && showTop && (
                <span className="rank-row__top">
                  <span className="rank-row__dot" aria-hidden="true" />
                  Mais comum: {CATEGORY_BY_ID[r.top].label}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function makeRow(id: string, name: string, counts: Counts, filter: CountFilter, km: number | null): Row {
  const total = sumCounts(counts, filter)
  const byCat = countsByCategory(counts, filter.yearIndex, CATEGORY_IDS.length).map((n, i) => (filter.visible[i] ? n : 0))
  const topIndex = byCat.reduce((best, n, i) => (n > byCat[best] ? i : best), 0)
  const perKm = km ? total / km : null
  return { id, name, total, perKm, rateKey: perKm ?? -1, top: byCat[topIndex] > 0 ? CATEGORY_IDS[topIndex] : null }
}

function sortRows(rows: Row[], sort: Sort): Row[] {
  const key = (r: Row) => (sort === 'total' ? r.total : r.rateKey)
  return rows.sort((a, b) => key(b) - key(a) || b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'))
}

/** A barra segue o critério da ordenação, para decrescer junto com a lista. */
const barValue = (r: Row, sort: Sort) => (sort === 'total' ? r.total : Math.max(0, r.rateKey))

function maxOf(rows: readonly Row[], sort: Sort): number {
  return Math.max(1e-9, ...rows.map((r) => barValue(r, sort)))
}

function RankingFilters({ typeSelectId, typeValue, visibleCount, sort, onTypesChange, onSort }: {
  typeSelectId: string
  typeValue: string
  visibleCount: number
  sort: Sort
  onTypesChange: (types: ReadonlySet<CrimeCategoryId>) => void
  onSort: (sort: Sort) => void
}) {
  return (
    <div className="ranking__filters">
      <div className="ranking__field">
        <label className="section-title" htmlFor={typeSelectId}>Tipo de crime</label>
        <div className="select-field">
          <select
            id={typeSelectId}
            value={typeValue}
            onChange={(e) => {
              const v = e.target.value
              onTypesChange(new Set(v === DEFAULT ? DEFAULT_CATEGORY_IDS : v ? [v as CrimeCategoryId] : CATEGORY_IDS))
            }}
          >
            <option value="">Todos os tipos</option>
            {DEFAULT_LABEL && <option value={DEFAULT}>{DEFAULT_LABEL}</option>}
            {typeValue === MIXED && <option value={MIXED} disabled>{visibleCount} tipos (escolhidos no mapa)</option>}
            {typeValue === NONE && <option value={NONE} disabled>Nenhum tipo selecionado</option>}
            {CRIME_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <ChevronIcon className="select-field__icon" />
        </div>
      </div>

      <div className="ranking__field">
        <span className="section-title" id={`${typeSelectId}-sort`}>Ordenar por</span>
        <div className="year-picker ranking__sort" role="radiogroup" aria-labelledby={`${typeSelectId}-sort`}>
          {SORTS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={sort === s.id}
              className="year-picker__btn"
              onClick={() => onSort(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const BAIRRO_TABS: { id: BairroTab; label: string }[] = [
  { id: 'crimes', label: 'Por crime' },
  { id: 'ruas', label: 'Por rua' },
]
const SORTS: { id: Sort; label: string }[] = [
  { id: 'total', label: 'Total' },
  { id: 'km', label: 'Por km de rua' },
]
const NO_YEARS: number[] = []
const MIXED = '__varios'
/** A seleção inicial: todos menos as categorias `offByDefault`. */
const DEFAULT = '__padrao'
const OFF_BY_DEFAULT = CRIME_CATEGORIES.filter((c) => c.offByDefault).map((c) => c.label)
const DEFAULT_LABEL = OFF_BY_DEFAULT.length ? `Todos, exceto ${OFF_BY_DEFAULT.join(' e ').toLowerCase()}` : ''
const NONE = '__nenhum'
