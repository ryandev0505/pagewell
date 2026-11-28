import { useCallback, useEffect, useRef, useState } from 'react'
import type { QuoteCardSpec } from '@shared/quote-card'
import { QuoteCard } from './QuoteCard'

declare global {
  interface Window {
    /** set by the card window: renders a card, resolving once it is ready to be captured */
    __renderCard?(spec: QuoteCardSpec): Promise<void>
  }
}

/**
 * The off-screen window the main process captures a quote card from. It waits for
 * `window.__renderCard(spec)`, which resolves once the fonts are in and the quote is
 * fitted.
 */
export default function CardWindow(): React.JSX.Element | null {
  const [spec, setSpec] = useState<QuoteCardSpec | null>(null)
  const ready = useRef<(() => void) | null>(null)
  useEffect(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.margin = '0'
    window.__renderCard = (next) =>
      new Promise<void>((resolve) => {
        ready.current = resolve
        setSpec(next)
      })
  }, [])
  const onReady = useCallback(() => ready.current?.(), [])
  return spec ? <QuoteCard spec={spec} onReady={onReady} /> : null
}
