import { useState } from 'react'
import { CollapseIcon, ExpandIcon } from './Icons'

export function DetailSizeButton() {
  const [full, setFull] = useState(false)

  return (
    <button
      className="detail-size"
      type="button"
      aria-label="Tela cheia"
      title={full ? 'Sair da tela cheia' : 'Tela cheia'}
      aria-pressed={full}
      onClick={() => setFull(!full)}
    >
      {full ? <CollapseIcon /> : <ExpandIcon />}
    </button>
  )
}
