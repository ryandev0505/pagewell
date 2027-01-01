import { movedBefore } from '@shared/collection-order'
import type { BookRecord, FinishedMarks, ImportResult, PictureQuestion, PicturesAs } from '@shared/types'
import { choiceDialog, confirmDialog, promptDialog, showToast } from '../components/Dialogs'
import { noDialogOpen } from '../components/dialog-focus'
import type { MenuItem } from '../components/Menu'
import type { Translate } from '../lib/app-store'
import { formatBytes } from '../lib/data-health'
import type { I18nKey } from '../lib/i18n'
import { staysOnRecord } from '../lib/read-records'
import { editBookInfo } from './BookInfoDialog'
import { collectionIdOf } from './filter'
import { importSummary, togetherImported } from './import-summary'
import { useLibrary } from './library-store'

export function openBook(id: string): void {
  void window.folio.openBook(id)
}

/** How long the message is shown that some files weren't added, and why: longer for each of those it names (three at most). */
const notAddedMs = (files: number): number => 8000 + 4000 * (Math.min(files, 3) - 1)

export function reportImport(result: ImportResult, t: Translate): void {
  // what was added, what was there already, and why each file that wasn't added wasn't
  const summary = importSummary(result, t)
  const locked = result.added.some((b) => b.locked)
  if (summary) showToast(summary, result.rejected.length || locked ? notAddedMs(result.rejected.length || 1) : 3200)
}

let opened: { result: ImportResult; until: number } | undefined

/**
 * What came of files opened with Pagewell that could not all be added. File Explorer opens
 * several as one start of Pagewell for each, a moment apart: while the message about the
 * last ones is shown, the next are added to it, so that none is put out by another.
 */
export function reportOpened(results: ImportResult[], t: Translate): void {
  if (!results.length) return
  const shown = opened && Date.now() < opened.until ? [opened.result] : []
  const result = togetherImported([...shown, ...results])
  opened = { result, until: Date.now() + notAddedMs(result.rejected.length || 1) }
  reportImport(result, t)
}

export async function addBooksViaDialog(t: Translate): Promise<void> {
  const result = await window.folio.importFiles()
  reportImport(result, t)
  // one book picked: it opens, as a book opened from File Explorer does (but one that can't be)
  const books = [...result.added, ...result.duplicates]
  if (books.length === 1 && !result.rejected.length && !result.added[0]?.locked) openBook(books[0].id)
}

/** How many of the books are named. */
const NAMED_BOOKS = 3

/** A title with its middle left out when it is as long as a paragraph: a volume's number is at its end. */
function shortTitle(title: string): string {
  const characters = [...title]
  return characters.length > 40 ? `${characters.slice(0, 24).join('')}…${characters.slice(-12).join('')}` : title
}

/** Asks what folders of pictures are to be: one book or several; or, of very large ones, whether they are to be copied. */
async function askPictures({ names, pictures, bytes, apart, one, suggested }: PictureQuestion, t: Translate): Promise<PicturesAs | null> {
  const listed = (all: string[]): string => all.slice(0, NAMED_BOOKS).map(shortTitle).join(t('importListSeparator')) + (all.length > NAMED_BOOKS ? t('picturesMore') : '')
  const name = listed(names)
  const body = t('picturesBody', { n: pictures.toLocaleString('en-US'), size: formatBytes(bytes), name })
  if (!one) {
    const title = apart.length > 1 ? t('picturesAddMany', { n: apart.length }) : t('picturesAddOne')
    return (await confirmDialog({ title, body: apart.length > 1 ? `${body} ${t('picturesTitles', { titles: listed(apart) })}` : body, okLabel: t('picturesAdd') })) ? 'apart' : null
  }
  const choices = {
    apart: { value: 'apart', label: t('picturesApart', { n: apart.length }), detail: listed(apart) },
    one: { value: 'one', label: t('picturesOne'), detail: t('picturesOneDetail', { name }) }
  } as const
  return choiceDialog<PicturesAs>({
    title: t('picturesTitle'),
    body,
    okLabel: t('picturesAdd'),
    chosen: suggested,
    choices: suggested === 'one' ? [choices.one, choices.apart] : [choices.apart, choices.one]
  })
}

export async function importPaths(paths: string[], t: Translate): Promise<void> {
  if (!paths.length) return
  const add = async (some: string[], as?: PicturesAs): Promise<ImportResult> => {
    useLibrary.setState({ importing: true })
    try {
      return await window.folio.importFiles(some, as)
    } finally {
      useLibrary.setState({ importing: false })
    }
  }
  const results = [await add(paths)]
  const { question } = results[0]
  if (question) await noDialogOpen()
  const as = question && (await askPictures(question, t))
  if (question && as) results.push(await add(question.folders, as))
  reportImport(togetherImported(results), t)
}

export async function removeBooksWithConfirm(books: BookRecord[], t: Translate): Promise<void> {
  if (!books.length) return
  const ok = await confirmDialog({
    title: books.length === 1 ? t('removeConfirmTitle', { title: books[0].title }) : t('removeConfirmMany', { n: books.length }),
    body: books.length === 1 ? t('removeConfirmBody') : t('removeConfirmBodyMany'),
    note: staysOnRecord(books, t),
    okLabel: t('removeShort'),
    danger: true
  })
  if (!ok) return
  await window.folio.removeBooks(books.map((b) => b.id))
  useLibrary.getState().setSelection([])
}

export async function newCollection(t: Translate, bookIds: string[] = []): Promise<string | null> {
  const name = await promptDialog({
    title: t('newCollection'),
    defaultValue: t('untitledCollection'),
    placeholder: t('collectionName')
  })
  if (!name) return null
  const collection = await window.folio.createCollection(name, bookIds)
  return collection.id
}

/** Moves a collection to stand before another, or last. It is shown there at once: the next key goes on from there. */
export function moveCollection(id: string, before: string | null): void {
  const { collections } = useLibrary.getState()
  const moved = movedBefore(collections, id, before)
  if (moved === collections) return
  useLibrary.setState({ collections: moved })
  void window.folio.moveCollection(id, before)
}

function toDateInput(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Edit Finished Date" for finished books. */
export async function editFinishedDate(books: BookRecord[], t: Translate): Promise<void> {
  const value = await promptDialog({
    title: t('finishedDate'),
    body: books.length === 1 ? books[0].title : t('nBooksMany', { n: books.length }),
    defaultValue: toDateInput(books[0].finishedAt ?? Date.now()),
    inputType: 'date'
  })
  if (!value) return
  const [y, m, d] = value.split('-').map(Number)
  if (!y || !m || !d) return
  const finishedAt = new Date(y, m - 1, d, 12).getTime()
  for (const book of books) void window.folio.updateBook(book.id, { finishedAt })
}

/** How long a message with a button is shown: to be read, and the button reached. */
const ACTION_MS = 10_000

/**
 * Marks books as finished, and says as what: those read in Pagewell today, the others as read
 * before. That is a guess, so the message has a button that turns it round. `as`: the reader says.
 */
export async function markFinished(ids: string[], t: Translate, as?: keyof FinishedMarks): Promise<void> {
  const { today, before } = await window.folio.markFinished(ids, as)
  const said = (marked: string[], one: I18nKey, many: I18nKey): string[] => {
    if (!marked.length) return []
    const title = useLibrary.getState().books.find((b) => b.id === marked[0])?.title ?? ''
    return [marked.length === 1 ? t(one, { title: shortTitle(title) }) : t(many, { n: marked.length })]
  }
  const parts = [...said(before, 'markedBeforeOne', 'markedBeforeMany'), ...said(today, 'markedTodayOne', 'markedTodayMany')]
  if (!parts.length) return
  const label = t(!before.length ? 'changeToBefore' : today.length ? 'changeAllToToday' : 'changeToToday')
  const run = (): void => void (before.length ? markFinished(before, t, 'today') : markFinished(today, t, 'before'))
  showToast(parts.join(t('importPartsSeparator')), ACTION_MS, { label, run })
}

/** Menu shown by the "…" button and on right-click for one or more books. */
export function bookMenuItems(books: BookRecord[], t: Translate): MenuItem[] {
  if (!books.length) return []
  const ids = books.map((b) => b.id)
  const single = books.length === 1 ? books[0] : null
  const { collections, section } = useLibrary.getState()
  const currentCollection = collectionIdOf(section)
  const allFinished = books.every((b) => b.finished)
  const allWant = books.every((b) => b.wantToRead)

  const items: MenuItem[] = []
  if (single) items.push({ label: t('open'), onSelect: () => openBook(single.id) }, { separator: true })

  items.push({
    label: allFinished ? t('markStillReading') : t('markFinished'),
    onSelect: () => {
      if (!allFinished) return void markFinished(ids, t)
      for (const b of books) void window.folio.updateBook(b.id, { finished: false })
    }
  })
  items.push({
    label: allWant ? t('removeFromWantToRead') : t('addToWantToRead'),
    onSelect: () => {
      for (const b of books) void window.folio.updateBook(b.id, { wantToRead: !allWant })
    }
  })
  items.push({
    label: t('addToCollection'),
    submenu: [
      ...collections.map((c) => ({
        label: c.name,
        checked: ids.every((id) => c.bookIds.includes(id)),
        onSelect: () => void window.folio.addToCollection(c.id, ids)
      })),
      ...(collections.length ? [{ separator: true } as MenuItem] : []),
      { label: `${t('newCollection')}…`, onSelect: () => void newCollection(t, ids) }
    ]
  })
  if (currentCollection) {
    items.push({
      label: t('removeFromCollection'),
      onSelect: () => void window.folio.removeFromCollection(currentCollection, ids)
    })
  }
  if (allFinished) {
    items.push({ label: t('editFinishedDate'), onSelect: () => void editFinishedDate(books, t) })
    if (books.some((b) => b.finishedAt)) items.push({ label: t('changeToBefore'), onSelect: () => void markFinished(ids, t, 'before') })
  }
  items.push({ separator: true })
  if (single) {
    items.push({ label: t('editInfo'), onSelect: () => editBookInfo(single) })
    items.push({ label: t('showInExplorer'), onSelect: () => void window.folio.showInFolder(single.id) })
    items.push({ separator: true })
  }
  items.push({ label: t('remove'), danger: true, onSelect: () => void removeBooksWithConfirm(books, t) })
  return items
}

/** Books a context action applies to: the whole selection if the clicked book is selected. */
export function targetBooks(clicked: BookRecord): BookRecord[] {
  const { selection, books } = useLibrary.getState()
  if (selection.includes(clicked.id) && selection.length > 1) {
    return books.filter((b) => selection.includes(b.id))
  }
  return [clicked]
}
