import { useMemo, useRef } from 'react'
import type { Annotation, Language } from '@shared/types'
import { languageLocale } from '@shared/language'
import { useDialogFocus } from '../components/dialog-focus'
import { IconExport, IconNotes, IconX } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { exportMenuItems } from './export-notes'
import { useAppStore, useT } from '../lib/app-store'
import { inBookOrder } from '../lib/book-order'
import { getEngine, isNotFound, openCard, recordJump, removeAnnotation, updateAnnotation, useReader } from './reader-store'
import { PeopleTab, useHasPeople } from './PeopleTab'
import { BookmarkList } from './TocPanel'
import { HIGHLIGHT_COLORS, HIGHLIGHT_LABELS, MARK_STYLES } from './themes'

function formatDate(ts: number, lang: Language): string {
  return new Date(ts).toLocaleDateString(languageLocale(lang), { month: 'short', day: 'numeric', year: 'numeric' })
}

export function NotesSidebar(): React.JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.settings.language)
  const annotations = useReader((s) => s.data.annotations)
  useReader((s) => s.unread) // drawn again when more of them can't be told of (isNotFound)
  const bookmarkCount = useReader((s) => s.data.bookmarks.length)
  const hasPeople = useHasPeople()
  const wanted = useReader((s) => s.notesTab)
  const tab = wanted === 'people' && !hasPeople ? 'notes' : wanted
  // a pane that stays open while you read: Tab goes on out of it to the page
  const paneRef = useRef<HTMLElement>(null)
  useDialogFocus(paneRef, { take: 'keyboard', trap: false, initial: '[role="tab"][aria-selected="true"]' })
  const sorted = useMemo(() => inBookOrder(annotations), [annotations])

  const groups: { chapter: string; items: Annotation[] }[] = []
  for (const a of sorted) {
    const chapter = a.chapter || ''
    const last = groups[groups.length - 1]
    if (last && last.chapter === chapter) last.items.push(a)
    else groups.push({ chapter, items: [a] })
  }

  const go = (a: Annotation): void => {
    const engine = getEngine()
    if (!engine) return
    recordJump()
    void engine.goTo(a.cfi ?? String(a.page))
  }

  const menu = (e: React.MouseEvent, a: Annotation): void => {
    e.preventDefault()
    openMenu(e.clientX, e.clientY, [
      ...MARK_STYLES.map((c) => ({
        label: t(HIGHLIGHT_LABELS[c]),
        checked: a.color === c,
        onSelect: () => updateAnnotation(a.id, { color: c })
      })),
      { separator: true },
      {
        label: a.note ? t('editNote') : t('addNote'),
        onSelect: () => {
          const el = (e.target as HTMLElement).closest('.note-card')
          useReader.setState({ noteEditor: { id: a.id, rect: el?.getBoundingClientRect() ?? new DOMRect(e.clientX, e.clientY, 1, 1) } })
        }
      },
      { label: t('makeCard'), onSelect: () => openCard({ quote: a.text, note: a.note }) },
      { label: t('copy'), onSelect: () => void navigator.clipboard.writeText(a.text) },
      { separator: true },
      { label: t('removeHighlight'), danger: true, onSelect: () => removeAnnotation(a.id) }
    ])
  }

  return (
    <aside
      id="notes-pane"
      ref={paneRef}
      className="notes-sidebar"
      aria-label={t('notesAndBookmarks')}
      onKeyDown={(e) => {
        // Esc with the focus in the pane puts it away (and the focus goes back where it was)
        if (e.key === 'Escape') {
          e.stopPropagation()
          useReader.setState({ notesOpen: false })
        }
      }}
    >
      <div className="notes-head">
        <div className="segmented-pivot notes-tabs" role="tablist" aria-label={t('notesAndBookmarks')}>
          {(
            [
              ['notes', t(hasPeople ? 'notesTabShort' : 'highlightsAndNotes'), annotations.length],
              ['bookmarks', t('bookmarks'), bookmarkCount],
              ...(hasPeople ? [['people', t('people'), 0] as const] : [])
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              role="tab"
              data-tab={key}
              aria-selected={tab === key}
              className={tab === key ? 'selected' : undefined}
              onClick={() => useReader.setState({ notesTab: key })}
            >
              {label}
              {count > 0 && <span className="notes-count">{count}</span>}
            </button>
          ))}
        </div>
        <button className="rp-close" aria-label={t('close')} title={t('close')} onClick={() => useReader.setState({ notesOpen: false })}>
          <IconX />
        </button>
      </div>
      {tab !== 'notes' ? (
        <div className="notes-scroll" role="tabpanel" key={tab}>
          {tab === 'people' ? <PeopleTab /> : <BookmarkList />}
        </div>
      ) : (
      <div className="notes-scroll" role="tabpanel">
        {annotations.length > 0 && (
          // the reader's notes, to take anywhere: Markdown, plain text, the clipboard
          <div className="notes-tools">
            <button
              className="notes-export"
              title={t('exportNotes')}
              aria-haspopup="menu"
              onClick={(e) => openMenuBelow(e.currentTarget, exportMenuItems(t, true), true)}
            >
              <IconExport />
              <span>{t('exportAction')}</span>
            </button>
          </div>
        )}
        {!annotations.length && (
          <div className="panel-empty">
            <IconNotes />
            <strong>{t('noNotes')}</strong>
            <span>{t('noNotesHint')}</span>
          </div>
        )}
        {groups.map((g, gi) => (
          <section key={gi} className="notes-group">
            {g.chapter && <h3>{g.chapter}</h3>}
            {g.items.map((a) => (
              <div
                key={a.id}
                className={isNotFound(a) ? 'note-card lost' : 'note-card'}
                role="button"
                tabIndex={0}
                onClick={() => go(a)}
                onKeyDown={(e) => {
                  // (the keys of the buttons on it are theirs: Enter on one is not Enter on the card)
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                  e.preventDefault()
                  go(a)
                }}
                onContextMenu={(e) => menu(e, a)}
              >
                <div className="note-card-meta">
                  <span>{formatDate(a.createdAt, lang)}</span>
                  {a.page ? <span>{t('pageN', { n: a.page })}</span> : null}
                  {isNotFound(a) && <span className="note-card-lost">{t('wordsNotFound')}</span>}
                </div>
                <div
                  className={`note-card-text${a.color === 'underline' ? ' underline' : ''}`}
                  style={{ '--hl': HIGHLIGHT_COLORS[a.color] } as React.CSSProperties}
                >
                  {a.text}
                </div>
                {a.note && <div className="note-card-note">{a.note}</div>}
                {isNotFound(a) ? (
                  // (its words aren't in this copy of the book: not drawn anywhere, and kept until removed)
                  <div className="note-card-actions">
                    <button
                      className="btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        go(a)
                      }}
                    >
                      {t('goToItsChapter')}
                    </button>
                    <button
                      className="btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        removeAnnotation(a.id)
                      }}
                    >
                      {t('removeHighlight')}
                    </button>
                  </div>
                ) : (
                  <button
                    className="note-card-delete"
                    title={t('removeHighlight')}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeAnnotation(a.id)
                    }}
                  >
                    <IconX />
                  </button>
                )}
              </div>
            ))}
          </section>
        ))}
      </div>
      )}
    </aside>
  )
}
