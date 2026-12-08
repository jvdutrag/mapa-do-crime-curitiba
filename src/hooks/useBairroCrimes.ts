import { useEffect, useMemo, useState } from 'react'
import { bairroYears, loadBairroYear, type BairroCrimes } from '../data/loadCrimes'

export type DetailsStatus = 'loading' | 'partial' | 'ready' | 'error'

interface State {
  key: string
  status: DetailsStatus
  /** Arquivos (bairro × ano) já recebidos, na ordem de chegada. */
  chunks: BairroCrimes[]
}

/** Downloads simultâneos. Dois bastam: os anos mais recentes chegam primeiro. */
const CONCURRENCY = 2

/**
 * Detalhes de um ou mais bairros, entregues aos poucos: com um ano filtrado,
 * só esse ano; sem filtro, do ano mais recente ao mais antigo. A lista (mais
 * recentes primeiro) aparece quando o primeiro arquivo chega, e os anos
 * anteriores entram em seguida (`status: 'partial'` até o último).
 */
export function useBairroCrimes(bairroIds: readonly string[], year: number | null): {
  status: DetailsStatus
  chunks: BairroCrimes[]
} {
  const key = `${bairroIds.join('|')}#${year ?? 'todos'}`
  const [state, setState] = useState<State>({ key, status: 'loading', chunks: [] })
  // Mais recente primeiro; bairros do mesmo ano lado a lado.
  const queue = useMemo(
    () =>
      key
        .slice(0, key.lastIndexOf('#'))
        .split('|')
        .filter(Boolean)
        .flatMap((id) => bairroYears(id).filter((y) => year === null || y === year).map((y) => ({ id, y })))
        .sort((a, b) => b.y - a.y),
    [key, year],
  )

  useEffect(() => {
    if (!queue.length) return
    let cancelled = false
    let next = 0
    let done = 0
    const worker = async () => {
      while (!cancelled && next < queue.length) {
        const { id, y } = queue[next++]
        const chunk = await loadBairroYear(id, y)
        if (cancelled) return
        done++
        const finished = done === queue.length
        // Primeiro arquivo desta chave: começa do zero (o estado ainda pode ser da anterior).
        setState((s) => ({ key, status: finished ? 'ready' : 'partial', chunks: s.key === key ? [...s.chunks, chunk] : [chunk] }))
      }
    }
    Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker)).catch((err) => {
      console.error(err)
      if (!cancelled) setState((s) => ({ key, status: 'error', chunks: s.key === key ? s.chunks : [] }))
    })
    return () => {
      cancelled = true
    }
  }, [key, queue])

  if (!queue.length) return { status: 'ready', chunks: [] }
  return state.key === key ? state : { status: 'loading', chunks: [] }
}
