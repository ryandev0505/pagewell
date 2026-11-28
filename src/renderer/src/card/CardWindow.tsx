import { useCallback, useEffect, useRef, useState } from 'react'
import type { CardSpec } from '@shared/quote-card'
import { QuoteCard } from './QuoteCard'
import { ReviewCard } from './ReviewCard'

declare global {
  interface Window {
    /** set by the card window: renders a card, resolving once it is ready to be captured */
    __renderCard?(spec: CardSpec): Promise<void>
  }
}

/**
 * The off-screen window the main process captures a quote card from. It waits for
 * `window.__renderCard(spec)`, which resolves once the fonts are in and the quote is
 * fitted.
 */
export default function CardWindow(): React.JSX.Element | null {
  const [spec, setSpec] = useState<CardSpec | null>(null)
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
  if (!spec) return null
  return spec.kind === 'review' ? <ReviewCard spec={spec} onReady={onReady} /> : <QuoteCard spec={spec} onReady={onReady} />
}
