import { useCallback, useEffect, useState } from 'react'
import { THEME_COLOR, type Theme } from '../config/map'

const STORAGE_KEY = 'mdc:theme'

function initialTheme(): Theme {
  // O script inline em index.html já resolveu o tema antes do primeiro paint.
  const fromDom = document.documentElement.dataset.theme
  if (fromDom === 'light' || fromDom === 'dark') return fromDom
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(STORAGE_KEY, next)
      } catch {
        /* storage indisponível (modo privado) */
      }
      return next
    })
  }, [])

  return { theme, toggleTheme }
}
