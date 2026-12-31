import { useEffect, useRef, useState } from 'react'
import type { PaperId, TypeStyleId } from '@shared/types'
import { bookTypeStyle, isDarkPage } from '@shared/reader-themes'
import { CARD_SIZES, CardSize, clampText, MAX_NOTE_LENGTH, MAX_QUOTE_LENGTH, QuoteCardSpec } from '@shared/quote-card'
import { QuoteCard } from '../card/QuoteCard'
import { useDialogFocus } from '../components/dialog-focus'
import { showToast } from '../components/Dialogs'
import { ratingMoment } from './RatingAsk'
import { useAppStore, useT } from '../lib/app-store'
import { PaperSwatches, Segmented, Toggle } from './ReadingPane'
import { CardDraft, closeCard, isChineseStyled, usePageScript, useReader } from './reader-store'
import { TYPE_STYLE_LABELS } from './themes'

/** Every type style but As published: the publisher's font belongs to the book. */
const CARD_TYPE_STYLES: TypeStyleId[] = ['classic', 'elegant', 'clear', 'ming', 'hei']
const PREVIEW_HEIGHT = 440
const HAN = /[㐀-鿿豈-﫿]/

/**
 * Makes a quote card from a passage: the paper, light or dark, the type style,
 * horizontal or vertical lines, the size, and whether to show the book and the note.
 * The preview is the card itself, scaled down; copying or saving renders it again at
 * full size.
 */
export function CardComposer({ draft }: { draft: CardDraft }): React.JSX.Element {
  const t = useT()
  const reader = useAppStore((s) => s.settings.reader)
  const systemDark = useAppStore((s) => s.systemDark)
  const language = useAppStore((s) => s.settings.language)
  const book = useReader((s) => s.book)
  const shownTitle = useReader((s) => s.shownTitle)
  const shownAuthor = useReader((s) => s.shownAuthor)
  const verticalBook = useReader((s) => !!s.data.chinese?.vertical)
  const script = usePageScript()
  const cjk = HAN.test(draft.quote)
  // the type style the book is set in
  const bookStyle = bookTypeStyle(reader, useReader(isChineseStyled))
  const [paper, setPaper] = useState<PaperId>(reader.paper)
  const [dark, setDark] = useState(isDarkPage(reader, systemDark))
  const [typeStyle, setTypeStyle] = useState<TypeStyleId>(CARD_TYPE_STYLES.includes(bookStyle) ? bookStyle : cjk ? 'ming' : 'classic')
  const [vertical, setVertical] = useState(cjk && verticalBook)
  const [size, setSize] = useState<CardSize>('portrait')
  const [showSource, setShowSource] = useState(true)
  const [showNote, setShowNote] = useState(true)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeCard()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const quote = clampText(draft.quote, MAX_QUOTE_LENGTH)
  const spec: QuoteCardSpec = {
    quote,
    note: showNote && draft.note?.trim() ? clampText(draft.note, MAX_NOTE_LENGTH) : undefined,
    title: shownTitle || book?.title || '',
    author: shownAuthor || book?.author || undefined,
    paper,
    dark,
    typeStyle,
    vertical: vertical && cjk,
    size,
    showSource,
    language,
    script
  }
  const { width, height } = CARD_SIZES[size]
  const scale = PREVIEW_HEIGHT / height

  const run = async (action: 'copy' | 'save'): Promise<void> => {
    setBusy(true)
    try {
      if (await window.folio.renderCard(spec, action)) {
        showToast(t(action === 'copy' ? 'imageCopied' : 'imageSaved'))
        ratingMoment('card')
      }
    } catch (err) {
      console.error('Quote card failed', err)
      showToast(t('cardFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeCard()}>
      <div ref={dialogRef} className="dialog card-dialog" role="dialog" aria-modal="true" aria-label={t('quoteCard')}>
        <div className="dialog-body">
          <h3>{t('quoteCard')}</h3>
          <div className="card-layout">
            <div className="card-preview" style={{ width: Math.round(width * scale), height: PREVIEW_HEIGHT }}>
              <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                <QuoteCard spec={spec} />
              </div>
            </div>
            <div className="card-options">
              <section>
                <h4>{t('paper')}</h4>
                <PaperSwatches value={paper} dark={dark} label={t('paper')} onChange={setPaper} />
                <Segmented
                  label={t('pageBackground')}
                  value={dark ? 'dark' : 'light'}
                  options={[
                    { key: 'light', label: t('backgroundLight') },
                    { key: 'dark', label: t('backgroundDark') }
                  ]}
                  onChange={(key) => setDark(key === 'dark')}
                />
              </section>
              <section>
                <h4>{t('typeStyle')}</h4>
                <Segmented<TypeStyleId>
                  label={t('typeStyle')}
                  value={typeStyle}
                  options={CARD_TYPE_STYLES.map((s) => ({ key: s, label: t(TYPE_STYLE_LABELS[s]) }))}
                  onChange={setTypeStyle}
                />
              </section>
              {cjk && (
                <section>
                  <h4>{t('cardLayout')}</h4>
                  <Segmented
                    label={t('cardLayout')}
                    value={vertical ? 'vertical' : 'horizontal'}
                    options={[
                      { key: 'horizontal', label: t('horizontalText') },
                      { key: 'vertical', label: t('verticalText') }
                    ]}
                    onChange={(key) => setVertical(key === 'vertical')}
                  />
                </section>
              )}
              <section>
                <h4>{t('cardSize')}</h4>
                <Segmented<CardSize>
                  label={t('cardSize')}
                  value={size}
                  options={[
                    { key: 'portrait', label: t('sizePortrait') },
                    { key: 'story', label: t('sizeStory') },
                    { key: 'square', label: t('sizeSquare') }
                  ]}
                  onChange={setSize}
                />
              </section>
              <section>
                <Toggle label={t('showSource')} on={showSource} onChange={setShowSource} />
                {!!draft.note?.trim() && <Toggle label={t('showNote')} on={showNote} onChange={setShowNote} />}
                {quote !== clampText(draft.quote, Infinity) && <p className="rp-hint">{t('quoteTooLong')}</p>}
              </section>
            </div>
          </div>
        </div>
        <div className="dialog-buttons">
          <button className="push-btn primary" disabled={busy} onClick={() => void run('copy')}>
            {t('copyImage')}
          </button>
          <button className="push-btn" disabled={busy} onClick={() => void run('save')}>
            {t('saveImage')}
          </button>
          <button className="push-btn" onClick={closeCard}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}
