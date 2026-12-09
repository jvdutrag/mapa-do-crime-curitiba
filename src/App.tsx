import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { CrimeMap, type BairroFocus, type SegmentSelection } from './components/CrimeMap'
import { FilterPanel, type BairroOption } from './components/FilterPanel'
import type { View } from './components/ViewSwitch'
import { CATEGORY_IDS, DEFAULT_CATEGORY_IDS } from './config/crimeCategories'
import { HEAT_COLORS } from './config/map'
import { loadBairroShape, loadSummary, segmentBairroId } from './data/loadCrimes'
import { useTheme } from './hooks/useTheme'
import { computeIntensity, countsByCategory, sumCounts, type CountFilter } from './lib/intensity'
import { formatNumber } from './lib/format'
import { CloseIcon, FocusIcon } from './components/Icons'
import type { CrimeCategoryId, DataSummary } from './types/crime'

// Painéis abertos por interação ficam fora do bundle inicial: o mapa e os
// filtros aparecem antes. Os chunks são buscados quando o navegador fica
// ocioso, então o primeiro clique já os encontra em cache.
const importSegmentDetails = () => import('./components/SegmentDetails')
const importBairroDetails = () => import('./components/BairroDetails')
const importBairroRanking = () => import('./components/BairroRanking')
const SegmentDetails = lazy(() => importSegmentDetails().then((m) => ({ default: m.SegmentDetails })))
const BairroDetails = lazy(() => importBairroDetails().then((m) => ({ default: m.BairroDetails })))
const BairroRanking = lazy(() => importBairroRanking().then((m) => ({ default: m.BairroRanking })))

function prefetchPanels() {
  const run = () => void Promise.all([importSegmentDetails(), importBairroDetails(), importBairroRanking()]).catch(() => {})
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 })
  else setTimeout(run, 2000)
}

type Status = 'loading' | 'ready' | 'error'

export default function App() {
  const { theme, toggleTheme } = useTheme()

  const [summary, setSummary] = useState<DataSummary | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [visibleTypes, setVisibleTypes] = useState<ReadonlySet<CrimeCategoryId>>(() => new Set(DEFAULT_CATEGORY_IDS))
  const [year, setYear] = useState<number | null>(null)
  const [selection, setSelection] = useState<SegmentSelection | null>(null)
  const [focusedBairro, setFocusedBairro] = useState<string | null>(null)
  const [loadedShape, setLoadedShape] = useState<BairroFocus | null>(null)
  const [route, setRoute] = useState<Route>(routeFromHash)
  const view = route.view

  // A visualização fica na URL (#ranking, #ranking/<bairro>): dá para compartilhar o link e usar o voltar do navegador.
  useEffect(() => {
    const onNav = () => setRoute(routeFromHash())
    window.addEventListener('popstate', onNav)
    window.addEventListener('hashchange', onNav)
    return () => {
      window.removeEventListener('popstate', onNav)
      window.removeEventListener('hashchange', onNav)
    }
  }, [])
  const navigate = useCallback((next: Route) => {
    setRoute(next)
    const hash = hashOf(next)
    if (window.location.hash !== hash) history.pushState(null, '', hash || window.location.pathname + window.location.search)
  }, [])
  const changeView = useCallback((next: View) => navigate({ view: next, bairro: null }), [navigate])
  const openRankingBairro = useCallback((bairro: string | null) => navigate({ view: 'ranking', bairro }), [navigate])

  useEffect(() => {
    const ctrl = new AbortController()
    loadSummary(ctrl.signal)
      .then((data) => {
        setSummary(data)
        setStatus('ready')
        prefetchPanels()
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          console.error(err)
          setStatus('error')
        }
      })
    return () => ctrl.abort()
  }, [])

  const filter = useMemo<CountFilter>(
    () => ({
      visible: CATEGORY_IDS.map((id) => visibleTypes.has(id)),
      yearIndex: year === null || !summary ? -1 : summary.years.indexOf(year),
    }),
    [visibleTypes, year, summary],
  )
  const intensity = useMemo(() => (summary ? computeIntensity(summary, filter) : null), [summary, filter])

  const { counts, total } = useMemo(() => {
    const byCat = summary ? countsByCategory(summary.totals, filter.yearIndex, CATEGORY_IDS.length) : []
    return {
      counts: Object.fromEntries(CATEGORY_IDS.map((id, i) => [id, byCat[i] ?? 0])) as Record<CrimeCategoryId, number>,
      total: byCat.reduce((a, b) => a + b, 0),
    }
  }, [summary, filter.yearIndex])

  const bairroOptions = useMemo<BairroOption[]>(
    () =>
      summary
        ? [...summary.bairros].map(([id, b]) => ({ id, name: b.name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        : [],
    [summary],
  )

  // Uma rua só fica selecionada dentro do bairro em foco: trocar ou sair do foco sempre fecha a rua.
  const clearSelection = useCallback(() => setSelection(null), [])
  const focusBairro = useCallback((id: string | null) => {
    setSelection(null)
    setFocusedBairro(id)
  }, [])
  const exitFocus = useCallback(() => focusBairro(null), [focusBairro])
  const selectStreet = useCallback(
    (next: SegmentSelection | null) => setSelection(next && isInBairro(next, focusedBairro) ? next : null),
    [focusedBairro],
  )
  const activeSelection = selection && isInBairro(selection, focusedBairro) ? selection : null
  const openBairro = useCallback(
    (id: string) => {
      focusBairro(id)
      changeView('mapa')
    },
    [focusBairro, changeView],
  )
  const openStreet = useCallback(
    (bairroId: string, segmentId: string, name: string) => {
      setFocusedBairro(bairroId)
      setSelection({ ids: [segmentId], name })
      changeView('mapa')
    },
    [changeView],
  )

  // Contorno do bairro em foco (para escurecer o resto do mapa).
  useEffect(() => {
    if (!focusedBairro) return
    let cancelled = false
    loadBairroShape(focusedBairro)
      .then((shape) => !cancelled && setLoadedShape({ id: focusedBairro, shape }))
      .catch((err) => console.error(err))
    return () => {
      cancelled = true
    }
  }, [focusedBairro])
  const focus = useMemo<BairroFocus | null>(
    () => (focusedBairro ? { id: focusedBairro, shape: loadedShape?.id === focusedBairro ? loadedShape.shape : null } : null),
    [focusedBairro, loadedShape],
  )
  const focusInfo = focusedBairro && summary?.bairros.get(focusedBairro)
  const focusCount = focusInfo ? sumCounts(focusInfo.counts, filter) : 0

  // Esc fecha os detalhes; com eles fechados, sai do bairro em foco.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || view !== 'mapa') return
      if (activeSelection) setSelection(null)
      else if (focusedBairro) focusBairro(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeSelection, focusedBairro, focusBairro, view])

  const toggleType = useCallback((id: CrimeCategoryId) => {
    setVisibleTypes((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const setAll = useCallback((visible: boolean) => setVisibleTypes(new Set(visible ? CATEGORY_IDS : [])), [])

  return (
    <div className="app">
      <main className="app__main">
        {/* O mapa continua montado no ranking (só fica inerte), para não ser recriado na volta. */}
        <div className="map-view" inert={view !== 'mapa'}>
          <CrimeMap
            theme={theme}
            intensity={intensity}
            bairros={summary?.bairros ?? null}
            selectedIds={activeSelection?.ids ?? NO_IDS}
            focus={focus}
            onSelect={selectStreet}
            onFocusBairro={focusBairro}
            onToggleTheme={toggleTheme}
          />

          <div className="overlay overlay--left">
            <FilterPanel
              counts={counts}
              total={total}
              visibleTypes={visibleTypes}
              years={summary?.years ?? NO_YEARS}
              year={year}
              bairros={bairroOptions}
              bairroId={focusedBairro}
              heatColors={HEAT_COLORS[theme]}
              loading={status === 'loading'}
              updatedAt={summary?.generatedAt}
              onToggleType={toggleType}
              onSetAll={setAll}
              onYearChange={setYear}
              onBairroChange={focusBairro}
              onViewChange={changeView}
            />
          </div>

          {summary && (activeSelection || focusInfo) && (
            <div className="overlay overlay--right">
              <Suspense fallback={null}>
              {activeSelection ? (
                <SegmentDetails
                  selection={activeSelection}
                  summary={summary}
                  filter={filter}
                  periodLabel={year === null ? '' : `em ${year}`}
                  onClose={clearSelection}
                />
              ) : focusInfo ? (
                <BairroDetails
                  bairroId={focusedBairro ?? ''}
                  bairro={focusInfo}
                  summary={summary}
                  filter={filter}
                  periodLabel={year === null ? '' : `em ${year}`}
                  onClose={exitFocus}
                />
              ) : null}
              </Suspense>
            </div>
          )}

          {focusInfo && (
            <div className="focus-chip" role="status">
              <FocusIcon />
              <span>
                <strong>{focusInfo.name}</strong>
                <span className="muted"> · {formatNumber(focusCount)} ocorrências{year === null ? '' : ` em ${year}`}</span>
              </span>
              <button type="button" className="focus-chip__close" onClick={exitFocus} aria-label={`Sair de ${focusInfo.name}`} title="Sair do bairro (Esc)">
                <CloseIcon />
              </button>
            </div>
          )}
        </div>

        {view === 'ranking' && (
          <Suspense fallback={null}>
          <BairroRanking
            summary={summary}
            year={year}
            visibleTypes={visibleTypes}
            filter={filter}
            onTypesChange={setVisibleTypes}
            bairroId={route.bairro && summary?.bairros.has(route.bairro) ? route.bairro : null}
            theme={theme}
            onYearChange={setYear}
            onBairroChange={openRankingBairro}
            onOpenBairro={openBairro}
            onOpenStreet={openStreet}
            onViewChange={changeView}
            onToggleTheme={toggleTheme}
          />
          </Suspense>
        )}

        {status === 'loading' && (
          <div className="toast" role="status">
            <span className="spinner" aria-hidden="true" /> Carregando ocorrências…
          </div>
        )}
        {status === 'error' && (
          <div className="toast toast--error" role="alert">
            Não foi possível carregar os dados.
          </div>
        )}
      </main>
    </div>
  )
}

function isInBairro(selection: SegmentSelection, bairroId: string | null): boolean {
  return !!bairroId && selection.ids.length > 0 && selection.ids.every((id) => segmentBairroId(id) === bairroId)
}

interface Route {
  view: View
  /** Bairro aberto no ranking de ruas. */
  bairro: string | null
}

function routeFromHash(): Route {
  const m = /^#ranking(?:\/(.+))?$/.exec(window.location.hash)
  return m ? { view: 'ranking', bairro: m[1] ? decodeURIComponent(m[1]) : null } : { view: 'mapa', bairro: null }
}

function hashOf({ view, bairro }: Route): string {
  if (view !== 'ranking') return ''
  return bairro ? `#ranking/${encodeURIComponent(bairro)}` : '#ranking'
}

const NO_IDS: string[] = []
const NO_YEARS: number[] = []
