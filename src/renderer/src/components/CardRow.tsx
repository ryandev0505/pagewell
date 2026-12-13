import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useT } from '../lib/app-store'
import { IconChevronLeft, IconChevronRight } from './Icons'

/**
 * A row of cards that scrolls sideways. Its scrollbar is hidden; arrows at its ends turn it
 * a page at a time and show only where there is more to see. A wheel or touchpad scrolls
 * it as before.
 */
export function CardRow({ children, label }: { children: ReactNode; /** a row of the reader's books: a list box with this name */ label?: string }): React.JSX.Element {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(true)

  const measure = (): void => {
    const el = ref.current
    if (!el) return
    setAtStart(el.scrollLeft <= 1)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
  }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [])
  // the cards themselves may change (a book added, covers loaded)
  useEffect(measure)

  const turn = (dir: 1 | -1): void => {
    const el = ref.current
    el?.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.8), behavior: 'smooth' })
  }

  return (
    <div className={`card-row-wrap${atStart ? '' : ' more-before'}${atEnd ? '' : ' more-after'}`}>
      <div className="card-row" ref={ref} {...(label ? { role: 'listbox', 'aria-label': label, 'aria-orientation': 'horizontal' as const } : {})}>
        {children}
      </div>
      {!atStart && (
        <button className="row-arrow start" aria-label={t('scrollBack')} title={t('scrollBack')} onClick={() => turn(-1)}>
          <IconChevronLeft />
        </button>
      )}
      {!atEnd && (
        <button className="row-arrow end" aria-label={t('scrollOn')} title={t('scrollOn')} onClick={() => turn(1)}>
          <IconChevronRight />
        </button>
      )}
    </div>
  )
}
