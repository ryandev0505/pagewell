import { useEffect, useRef, useState } from 'react'
import type { HighlightColor } from '@shared/types'
import { showToast } from '../components/Dialogs'
import { IconCopy, IconDictionary, IconGlobe, IconHeadphones, IconNote, IconPerson, IconQuoteCard, IconSearch, IconTrash, IconUnderline } from '../components/Icons'
import { Popover } from '../components/Popover'
import { useT } from '../lib/app-store'
import { askWho, canAskWho, readAloudFrom, searchWeb } from './reader-actions'
import { runSearch } from './SearchPanel'
import {
  addHighlight,
  canLookUp,
  getEngine,
  lastHighlightColor,
  openCard,
  openLookup,
  removeAnnotation,
  saveNote,
  updateAnnotation,
  useReader
} from './reader-store'
import { HIGHLIGHT_COLORS, HIGHLIGHT_LABELS, HIGHLIGHT_ORDER } from './themes'

function close(): void {
  useReader.setState({ selection: null, activeAnnotation: null })
}

function ColorButtons({ current, onPick }: { current?: HighlightColor; onPick(c: HighlightColor): void }): React.JSX.Element {
  const t = useT()
  return (
    <div className="sel-colors">
      {HIGHLIGHT_ORDER.map((c) => (
        <button
          key={c}
          className={`sel-color${current === c ? ' current' : ''}`}
          style={{ '--hl': HIGHLIGHT_COLORS[c] } as React.CSSProperties}
          title={t(HIGHLIGHT_LABELS[c])}
          aria-label={t(HIGHLIGHT_LABELS[c])}
          aria-pressed={current === c}
          onClick={() => onPick(c)}
        />
      ))}
      <span className="sel-colors-sep" aria-hidden="true" />
      <button
        className={`sel-underline${current === 'underline' ? ' current' : ''}`}
        style={{ '--hl': HIGHLIGHT_COLORS.underline } as React.CSSProperties}
        title={t('colorUnderline')}
        aria-label={t('colorUnderline')}
        aria-pressed={current === 'underline'}
        onClick={() => onPick('underline')}
      >
        <IconUnderline />
      </button>
    </div>
  )
}

async function copyText(text: string, t: ReturnType<typeof useT>): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showToast(t('copied'), 1200)
  } catch {
    // ignore
  }
}

/** The menu shown above selected text, or above an existing highlight when clicked. */
export function SelectionMenu(): React.JSX.Element | null {
  const t = useT()
  const selection = useReader((s) => s.selection)
  const kind = useReader((s) => s.engineKind)
  const active = useReader((s) => s.activeAnnotation)
  const annotations = useReader((s) => s.data.annotations)
  const annotation = active ? annotations.find((a) => a.id === active.id) : undefined

  if (selection) {
    const text = selection.text
    return (
      <Popover anchorRect={selection.clientRect} onClose={close} placement="top" className="selection-menu" offset={4} label={t('highlight')}>
        <ColorButtons onPick={(c) => addHighlight(selection, c)} />
        <div className="sel-actions">
          {canLookUp(selection) && (
            <button onClick={() => openLookup(selection)}>
              <IconDictionary />
              {t('lookUp')}
            </button>
          )}
          {canAskWho(selection) && (
            <button onClick={askWho}>
              <IconPerson />
              {t('whoIsThis')}
            </button>
          )}
          <button
            onClick={() => {
              const a = addHighlight(selection, lastHighlightColor())
              useReader.setState({ noteEditor: { id: a.id, rect: selection.clientRect } })
            }}
          >
            <IconNote />
            {t('addNote')}
          </button>
          <button
            onClick={() => {
              getEngine()?.clearSelection()
              openCard({ quote: text })
            }}
          >
            <IconQuoteCard />
            {t('makeCard')}
          </button>
          <button
            onClick={() => {
              void copyText(text, t)
              getEngine()?.clearSelection()
              close()
            }}
          >
            <IconCopy />
            {t('copy')}
          </button>
          <button
            onClick={() => {
              getEngine()?.clearSelection()
              useReader.setState({ selection: null, panel: 'search' })
              runSearch(text.slice(0, 80))
            }}
          >
            <IconSearch />
            {t('searchInBook')}
          </button>
          <button
            onClick={() => {
              searchWeb(text)
              close()
            }}
          >
            <IconGlobe />
            {t('searchWeb')}
          </button>
          {/* a book that reflows is read on from here to its end (a PDF keeps its right-click Speak) */}
          {selection.cfi && kind === 'epub' && (
            <button onClick={() => readAloudFrom(selection.cfi!)}>
              <IconHeadphones />
              {t('readAloudFromHere')}
            </button>
          )}
        </div>
      </Popover>
    )
  }

  if (active && annotation) {
    return (
      <Popover anchorRect={active.rect} onClose={close} placement="top" className="selection-menu" offset={4} label={t('highlight')}>
        <ColorButtons current={annotation.color} onPick={(c) => updateAnnotation(annotation.id, { color: c })} />
        <div className="sel-actions">
          <button onClick={() => useReader.setState({ noteEditor: { id: annotation.id, rect: active.rect }, activeAnnotation: null })}>
            <IconNote />
            {annotation.note ? t('editNote') : t('addNote')}
          </button>
          <button onClick={() => openCard({ quote: annotation.text, note: annotation.note })}>
            <IconQuoteCard />
            {t('makeCard')}
          </button>
          <button
            onClick={() => {
              void copyText(annotation.text, t)
              close()
            }}
          >
            <IconCopy />
            {t('copy')}
          </button>
          <button className="danger" onClick={() => removeAnnotation(annotation.id)}>
            <IconTrash />
            {t('removeHighlight')}
          </button>
        </div>
      </Popover>
    )
  }
  return null
}

/** Sticky-note style editor for a highlight's note. */
export function NoteEditor(): React.JSX.Element | null {
  const t = useT()
  const editor = useReader((s) => s.noteEditor)
  const annotation = useReader((s) => s.data.annotations.find((a) => a.id === s.noteEditor?.id))
  const [value, setValue] = useState(annotation?.note ?? '')
  const ref = useRef<HTMLTextAreaElement>(null)
  /** the note as the editor opened with it */
  const opened = useRef('')
  const id = editor?.id

  const save = (closing = false): void => {
    if (id) saveNote(id, value, opened.current, closing)
    useReader.setState({ noteEditor: null })
  }
  const saveNow = useRef(save)
  saveNow.current = save

  // What is being typed as the window closes, or the app quits, is saved too. (Before ReaderApp's
  // flush, as a capturing listener is: that waits until what was sent has arrived.)
  useEffect(() => {
    const flush = (): void => saveNow.current(true)
    window.addEventListener('beforeunload', flush, true)
    return () => window.removeEventListener('beforeunload', flush, true)
  }, [])

  useEffect(() => {
    opened.current = annotation?.note ?? ''
    setValue(opened.current)
    ref.current?.focus({ preventScroll: true })
    const timer = setTimeout(() => ref.current?.focus({ preventScroll: true }), 60)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!editor || !annotation) return null
  return (
    <Popover anchorRect={editor.rect} onClose={() => save()} placement="bottom" width={300} className="note-editor" label={t('editNote')}>
      <div className="note-quote" style={{ borderColor: HIGHLIGHT_COLORS[annotation.color] }}>
        {annotation.text}
      </div>
      <textarea
        ref={ref}
        autoFocus
        value={value}
        placeholder={t('notePlaceholder')}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save()
          e.stopPropagation()
        }}
      />
      <div className="note-actions">
        <button className="btn accent" onClick={() => save()}>
          {t('done')}
        </button>
      </div>
    </Popover>
  )
}
