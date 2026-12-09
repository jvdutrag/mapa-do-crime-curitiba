import { useState } from 'react'

export function DetailSizeButton() {
  const [full, setFull] = useState(false)

  return (
    <button
      className="detail-size"
      type="button"
      aria-pressed={full}
      onClick={() => setFull(!full)}
    >
      Tela cheia
    </button>
  )
}
