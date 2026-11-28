import { useLayoutEffect, useRef } from 'react'
import { TYPE_STYLE_TYPOGRAPHY } from '@shared/reader-themes'
import { CARD_SIZES, QuoteCardSpec } from '@shared/quote-card'
import { fontCss, paperColors } from '../reader/themes'
import '../styles/card.css'

/** The largest and smallest quote sizes, in px on a 1080 px wide card. */
const MAX_FONT = 76
const MIN_FONT = 30

const HAN = /[㐀-鿿豈-﫿]/

/**
 * A quote card at its full pixel size: the passage on one of the papers, a marker
 * stroke in the highlight's ink at its head, the book's title and author, and the
 * Pagewell mark. The quote is set as large as fits. The reader shows it scaled down
 * as a preview; the card window renders it once more for the image.
 */
export function QuoteCard({ spec, onReady }: { spec: QuoteCardSpec; onReady?(): void }): React.JSX.Element {
  const { width, height } = CARD_SIZES[spec.size]
  const colors = paperColors(spec.paper, spec.dark)
  const face = paperColors(spec.paper, false).bg
  const typography = TYPE_STYLE_TYPOGRAPHY[spec.typeStyle]
  const cjk = HAN.test(spec.quote + spec.title)
  const vertical = spec.vertical && cjk
  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)

  // the largest size at which the quote (and the note) fits its box
  useLayoutEffect(() => {
    let live = true
    const fit = (): void => {
      const box = boxRef.current
      const text = textRef.current
      if (!box || !text) return
      for (let size = MAX_FONT; size >= MIN_FONT; size -= 2) {
        text.style.fontSize = `${size}px`
        if (vertical ? text.offsetWidth <= box.clientWidth : text.offsetHeight <= box.clientHeight) break
      }
    }
    fit()
    void document.fonts.ready.then(() => {
      if (!live) return
      fit()
      requestAnimationFrame(() => requestAnimationFrame(() => live && onReady?.()))
    })
    return () => {
      live = false
    }
  }, [spec, vertical, onReady])

  const style = {
    width,
    height,
    background: colors.bg,
    color: colors.text,
    fontFamily: fontCss(typography.fontFamily) || 'serif',
    '--qc-text': colors.text,
    '--qc-secondary': colors.secondary,
    '--qc-face': face,
    '--qc-ink': spec.ink,
    '--qc-dark': spec.dark ? 1 : 0
  } as React.CSSProperties

  return (
    <div
      className={`qc ${vertical ? 'vertical' : 'horizontal'}${colors.texture ? ' textured' : ''}${spec.dark ? ' dark' : ''}${spec.showSource ? '' : ' no-source'}`}
      style={style}
      lang={cjk ? 'zh-Hant' : 'en'}
    >
      <span className="qc-fold" aria-hidden="true" />
      <div className="qc-box" ref={boxRef}>
        <div className="qc-text" ref={textRef} style={{ fontWeight: typography.bold ? 700 : 400 }}>
          <p className="qc-quote">{spec.quote}</p>
          {spec.note && <p className="qc-note">{spec.note}</p>}
        </div>
      </div>
      {spec.showSource && (
        <div className="qc-source">
          <span className="qc-title">{cjk ? `《${spec.title}》` : spec.title}</span>
          {spec.author && <span className="qc-author">{spec.author}</span>}
        </div>
      )}
      <span className="qc-mark">{spec.language === 'zh-TW' ? '頁頁 Pagewell' : 'Pagewell'}</span>
    </div>
  )
}
