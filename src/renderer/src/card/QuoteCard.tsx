import { useLayoutEffect, useRef } from 'react'
import { languageScript, scriptLang } from '@shared/language'
import { TYPE_STYLE_TYPOGRAPHY } from '@shared/reader-themes'
import { CARD_SIZES, QuoteCardSpec } from '@shared/quote-card'
import { apostropheFont, shownApostrophes } from '../reader/apostrophes'
import { fontChoice, fontCss, paperColors } from '../reader/themes'
import { PageFrame, Seal, VERMILION } from './parts'
import { typographic } from './review-text'
import '../styles/card.css'

/** The largest and smallest quote sizes, in px on a 1080 px wide card. Vertical lines
 * can be set larger: a short passage fills the page instead of leaving empty lines. */
const MAX_FONT = 72
const MAX_VERTICAL_FONT = 120
const MIN_FONT = 30
/** vertical lines are this many times the type size apart, ruled between (界行) */
const COLUMN_PITCH = 1.9

const HAN = /[㐀-鿿豈-﫿]/

/**
 * A quote card at its full pixel size: a page of a well-made book. The passage sits in
 * the frame of an old book's page; in vertical lines, ruled between as in a thread-bound
 * book, with the source in the last line and the reader's note as a comment in
 * vermilion (朱批); in horizontal lines, under a running head with the book's title.
 * The 頁頁 seal is stamped at the foot. The passage is set as large as fits.
 */
export function QuoteCard({ spec, onReady }: { spec: QuoteCardSpec; onReady?(): void }): React.JSX.Element {
  const { width, height } = CARD_SIZES[spec.size]
  const colors = paperColors(spec.paper, spec.dark)
  const typography = TYPE_STYLE_TYPOGRAPHY[spec.typeStyle]
  const cjk = HAN.test(spec.quote + spec.title)
  const script = spec.script ?? languageScript(spec.language)
  const vertical = spec.vertical && cjk
  const vermilion = spec.dark ? VERMILION.dark : VERMILION.light
  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)

  // the largest size at which the passage (and the note) fits its box
  useLayoutEffect(() => {
    let live = true
    const fit = (): void => {
      const box = boxRef.current
      const text = textRef.current
      if (!box || !text) return
      for (let size = vertical ? MAX_VERTICAL_FONT : MAX_FONT; size >= MIN_FONT; size -= 2) {
        text.style.fontSize = `${size}px`
        if (vertical) {
          // whole columns, so the text sits on the rules
          box.style.setProperty('--pitch', `${Math.round(size * COLUMN_PITCH)}px`)
          if (text.offsetWidth <= box.clientWidth) break
        } else if (text.offsetHeight <= box.clientHeight) break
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

  // an English word's apostrophe in Chinese text: a Chinese font draws it as a quotation mark, a
  // character wide, and vertical lines stand it upright in any font (apostrophes.ts)
  const fonts = fontCss(typography.fontFamily, script, cjk) || 'serif'
  const apart = cjk && (vertical || !!fontChoice(typography.fontFamily).wideApostrophe)
  const shown = (s: string): string => (apart ? shownApostrophes(s) : s)

  const style = {
    width,
    height,
    background: colors.bg,
    color: colors.text,
    fontFamily: apart ? apostropheFont(fonts) : fonts,
    '--ink': colors.text,
    '--ink-soft': colors.secondary,
    '--vermilion': vermilion
  } as React.CSSProperties

  const title = cjk ? shown(`《${spec.title}》`) : typographic(spec.title)
  const author = spec.author && (cjk ? shown(spec.author) : typographic(spec.author))
  const note = spec.note && shown(spec.note)
  const seal = <Seal height={vertical ? 120 : 104} color={vermilion} paper={colors.bg} />
  // an opening quote mark hangs in the margin, so the words line up (Latin text only)
  const text = cjk ? shown(spec.quote) : typographic(spec.quote)
  const hang = !cjk && /^[“‘]/.test(text)
  const quote = hang ? (
    <>
      <span className="qc-hang">{text[0]}</span>
      {text.slice(1)}
    </>
  ) : (
    text
  )

  return (
    <div className={`card qc ${vertical ? 'vertical' : 'horizontal'} size-${spec.size}${colors.texture ? ' textured' : ''}`} style={style} lang={cjk ? scriptLang(script) : 'en'}>
      <PageFrame>
        {vertical ? (
          <>
            <div className="qc-box" ref={boxRef}>
              <div className="qc-rules" aria-hidden="true" />
              <div className="qc-text" ref={textRef} style={{ fontWeight: typography.bold ? 700 : 400 }}>
                <p className="qc-quote">{text}</p>
                {note && <p className="qc-note">{note}</p>}
              </div>
            </div>
            <div className="qc-colophon">
              {spec.showSource && (
                <p className="qc-source">
                  {title}
                  {author && <span className="qc-author">{author}</span>}
                </p>
              )}
              {seal}
            </div>
          </>
        ) : (
          <>
            {spec.showSource && (
              <p className="qc-head">
                {cjk ? title : <i>{title}</i>}
                {author && <span className="qc-author">{cjk ? `　${author}` : `, ${author}`}</span>}
              </p>
            )}
            <div className="qc-box" ref={boxRef}>
              <div className="qc-text" ref={textRef} style={{ fontWeight: typography.bold ? 700 : 400 }}>
                <p className="qc-quote">{quote}</p>
                {note && <p className="qc-note">{note}</p>}
              </div>
            </div>
            <div className="qc-foot">
              {seal}
              {/* in Chinese the seal says 頁頁; in English the name goes beside it */}
              {!cjk && <span className="card-name">Pagewell</span>}
            </div>
          </>
        )}
      </PageFrame>
    </div>
  )
}
