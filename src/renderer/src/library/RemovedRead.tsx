import { languageLocale } from '@shared/language'
import type { ReadBook } from '@shared/types'
import { confirmDialog } from '../components/Dialogs'
import { focusFirst } from '../components/dialog-focus'
import { IconX } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'

/**
 * The books that were finished and have been removed since, in a few lines under the year they
 * count in (or, in the list, under all the finished books). Each has a button to take it out.
 */
export function RemovedRead({ books, year }: { books: ReadBook[]; year?: number | null }): React.JSX.Element | null {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  if (!books.length) return null
  const day = (at: number): string =>
    new Date(at).toLocaleDateString(languageLocale(language), { year: year ? undefined : 'numeric', month: 'short', day: 'numeric' })
  const forget = async (line: Element, { id, title, finishedAt }: ReadBook): Promise<void> => {
    const ok = await confirmDialog({
      title: t('forgetReadConfirm', { title }),
      body: t('forgetReadBody', { year: new Date(finishedAt!).getFullYear() }),
      okLabel: t('deleteAction'),
      danger: true
    })
    if (!ok) return
    // (the next one has the focus, or the one before: this one goes with its button)
    focusFirst((line.nextElementSibling ?? line.previousElementSibling)?.querySelector('button'))
    await window.folio.forgetRead(id)
  }
  const heading = year ? t('removedReadIn', { year }) : t('removedRead')
  return (
    <div className="removed-read">
      <p>{heading}</p>
      <ul aria-label={heading}>
        {books.map((book) => (
          <li key={book.id}>
            <span className="removed-read-title" title={book.title}>
              {book.title}
            </span>
            <span className="removed-read-author">{book.author}</span>
            <span className="removed-read-day">{day(book.finishedAt!)}</span>
            <button className="btn subtle icon" aria-label={t('forgetRead', { title: book.title })} title={t('forgetRead', { title: book.title })} onClick={(e) => void forget(e.currentTarget.closest('li')!, book)}>
              <IconX />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
