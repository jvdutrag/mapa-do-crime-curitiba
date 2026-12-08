import { ChevronIcon } from './Icons'

interface Props {
  years: readonly number[]
  /** `null` = todo o período. */
  year: number | null
  onChange: (year: number | null) => void
}

/** "Todos" à esquerda e o ano específico num menu colado à direita. */
export function YearField({ years, year, onChange }: Props) {
  if (years.length === 0) return null
  return (
    <div className="year-field" data-all={year === null} role="group" aria-label="Período">
      <button type="button" className="year-field__all" aria-pressed={year === null} onClick={() => onChange(null)}>
        Todos
      </button>
      <div className="select-field">
        <select
          aria-label="Ano"
          value={year ?? ''}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Ano específico</option>
          {[...years].sort((a, b) => b - a).map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <ChevronIcon className="select-field__icon" />
      </div>
    </div>
  )
}
