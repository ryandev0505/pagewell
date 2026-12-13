import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import type { BookRecord } from '@shared/types'
import { BookCover, GeneratedCover } from '../components/BookCover'
import { useDialogFocus } from '../components/dialog-focus'
import { useT } from '../lib/app-store'
import { imageUrlToJpeg } from './importer'

const useInfoDialog = create<{ book: BookRecord | null }>(() => ({ book: null }))

/** "Edit info…": a book's title, author and cover. */
export function editBookInfo(book: BookRecord): void {
  useInfoDialog.setState({ book })
}

/** The cover as it will be: the book's own, a picture just chosen, or the one Pagewell draws. */
type CoverChoice = { kind: 'keep' } | { kind: 'picture'; url: string } | { kind: 'drawn' }

function InfoDialog({ book }: { book: BookRecord }): React.JSX.Element {
  const t = useT()
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author)
  const [cover, setCover] = useState<CoverChoice>({ kind: 'keep' })
  const [saving, setSaving] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useDialogFocus(formRef)

  const close = (): void => {
    if (cover.kind === 'picture') URL.revokeObjectURL(cover.url)
    useInfoDialog.setState({ book: null })
  }

  useEffect(() => {
    titleRef.current?.focus()
    titleRef.current?.select()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = async (): Promise<void> => {
    const name = title.trim()
    if (!name || saving) return
    setSaving(true)
    try {
      if (cover.kind === 'picture') await window.folio.saveCover(book.id, await imageUrlToJpeg(cover.url, book.format === 'audio'))
      else if (cover.kind === 'drawn') await window.folio.clearCover(book.id)
      await window.folio.updateBook(book.id, { title: name, author: author.trim() })
    } finally {
      close()
    }
  }

  const shown = { ...book, title: title.trim() || book.title, author: author.trim() }
  const hasPicture = cover.kind === 'picture' || (cover.kind === 'keep' && book.hasCover)
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        ref={formRef}
        className="dialog book-info-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('editInfoTitle')}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="dialog-body">
          <h3>{t('editInfoTitle')}</h3>
          <div className="book-info">
            <div className="book-info-cover">
              <div className="book-info-cover-box">
                {cover.kind === 'picture' ? (
                  <div className={`book-cover ${book.format === 'audio' ? 'is-audio' : 'is-book'}`}>
                    <img src={cover.url} alt="" />
                  </div>
                ) : cover.kind === 'drawn' ? (
                  <div className={`book-cover ${book.format === 'audio' ? 'is-audio' : 'is-book'}`}>
                    <GeneratedCover title={shown.title} author={shown.author} format={book.format} />
                  </div>
                ) : (
                  <BookCover book={shown} />
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                data-testid="cover-file"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  if (cover.kind === 'picture') URL.revokeObjectURL(cover.url)
                  setCover({ kind: 'picture', url: URL.createObjectURL(file) })
                }}
              />
              <button type="button" className="push-btn" onClick={() => fileRef.current?.click()}>
                {t('chooseCover')}
              </button>
              {hasPicture && (
                <button type="button" className="btn hyperlink" onClick={() => setCover({ kind: 'drawn' })}>
                  {t('useDrawnCover')}
                </button>
              )}
            </div>
            <div className="book-info-fields">
              <label>
                <span>{t('bookTitleLabel')}</span>
                <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t('bookTitleLabel')} />
              </label>
              <label>
                <span>{t('bookAuthorLabel')}</span>
                <input value={author} onChange={(e) => setAuthor(e.target.value)} aria-label={t('bookAuthorLabel')} />
              </label>
            </div>
          </div>
        </div>
        <div className="dialog-buttons">
          <button type="submit" className="push-btn primary" disabled={!title.trim() || saving}>
            {t('save')}
          </button>
          <button type="button" className="push-btn" onClick={close}>
            {t('cancel')}
          </button>
        </div>
      </form>
    </div>
  )
}

export function BookInfoDialogHost(): React.JSX.Element | null {
  const book = useInfoDialog((s) => s.book)
  return book ? <InfoDialog key={book.id} book={book} /> : null
}
