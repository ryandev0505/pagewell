import { useState } from 'react'
import { confirmDialog, promptDialog } from '../components/Dialogs'
import {
  IconCollection,
  IconFinished,
  IconGear,
  IconHome,
  IconLibrary,
  IconPlus,
  IconStore,
  IconWantToRead
} from '../components/Icons'
import { openMenu } from '../components/Menu'
import { useT } from '../lib/app-store'
import { markFinished, moveCollection, newCollection } from './actions'
import { collectionIdOf, type SectionId } from './filter'
import { useLibrary } from './library-store'

export const BOOK_DRAG_TYPE = 'application/x-folio-books'
/** A collection dragged to another place among them. */
const COLLECTION_DRAG_TYPE = 'application/x-pagewell-collection'

interface NavItemProps {
  id: SectionId
  icon: React.ReactNode
  label: string
  onContextMenu?(e: React.MouseEvent): void
  droppable?: boolean
  onDropBooks?(ids: string[]): void
  /** it can be moved among its neighbours: another is dropped above or below it, and the keys move it */
  move?: { drop(id: string, below: boolean): void; step(by: 1 | -1): void }
}

function NavItem({ id, icon, label, onContextMenu, droppable, onDropBooks, move }: NavItemProps): React.JSX.Element {
  const section = useLibrary((s) => s.section)
  const setSection = useLibrary((s) => s.setSection)
  const [dropTarget, setDropTarget] = useState(false)
  const [dropLine, setDropLine] = useState<'above' | 'below' | null>(null)
  const [dragged, setDragged] = useState(false)
  const selected = section === id
  return (
    <button
      className={`nav-item${selected ? ' selected' : ''}${dropTarget ? ' drop-target' : ''}${dropLine ? ` drop-${dropLine}` : ''}${dragged ? ' dragged' : ''}`}
      aria-current={selected ? 'page' : undefined}
      aria-keyshortcuts={move ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      onClick={() => setSection(id)}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (!move || !e.altKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
        e.preventDefault()
        move.step(e.key === 'ArrowUp' ? -1 : 1)
      }}
      draggable={!!move}
      onDragStart={(e) => {
        if (!move) return
        e.dataTransfer.setData(COLLECTION_DRAG_TYPE, id)
        e.dataTransfer.effectAllowed = 'move'
        setDragged(true)
      }}
      onDragEnd={() => setDragged(false)}
      onDragOver={(e) => {
        if (move && !dragged && e.dataTransfer.types.includes(COLLECTION_DRAG_TYPE)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const { top, height } = e.currentTarget.getBoundingClientRect()
          setDropLine(e.clientY > top + height / 2 ? 'below' : 'above')
        }
        if (droppable && e.dataTransfer.types.includes(BOOK_DRAG_TYPE)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDropTarget(true)
        }
      }}
      onDragLeave={() => {
        setDropTarget(false)
        setDropLine(null)
      }}
      onDrop={(e) => {
        setDropTarget(false)
        setDropLine(null)
        const collection = e.dataTransfer.getData(COLLECTION_DRAG_TYPE)
        if (collection && move) {
          e.preventDefault()
          move.drop(collection, dropLine === 'below')
        }
        const raw = e.dataTransfer.getData(BOOK_DRAG_TYPE)
        if (raw && onDropBooks) {
          e.preventDefault()
          e.stopPropagation()
          onDropBooks(JSON.parse(raw) as string[])
        }
      }}
      // collection names can be cut off; the other labels always fit
      title={onContextMenu ? label : undefined}
    >
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
    </button>
  )
}

/** Navigation pane of the library window (Windows NavigationView). */
export function Sidebar(): React.JSX.Element {
  const t = useT()
  const collections = useLibrary((s) => s.collections)
  const section = useLibrary((s) => s.section)
  const setSection = useLibrary((s) => s.setSection)
  /** where a collection has been moved to, for a screen reader */
  const [moved, setMoved] = useState('')

  const step = (id: string, by: 1 | -1): void => {
    const list = useLibrary.getState().collections
    const to = list.findIndex((c) => c.id === id) + by
    if (to < 0 || to >= list.length) return
    setMoved(t('collectionMoved', { name: list[to - by].name, n: to + 1, total: list.length }))
    moveCollection(id, list[by > 0 ? to + 1 : to]?.id ?? null)
  }

  const collectionMenu = (e: React.MouseEvent, id: string, name: string): void => {
    e.preventDefault()
    const at = collections.findIndex((c) => c.id === id)
    openMenu(e.clientX, e.clientY, [
      {
        label: `${t('rename')}…`,
        onSelect: async () => {
          const value = await promptDialog({ title: t('rename'), defaultValue: name, placeholder: t('collectionName') })
          if (value) await window.folio.renameCollection(id, value)
        }
      },
      { label: t('moveUp'), disabled: at === 0, onSelect: () => step(id, -1) },
      { label: t('moveDown'), disabled: at === collections.length - 1, onSelect: () => step(id, 1) },
      { separator: true },
      {
        label: t('deleteCollection'),
        danger: true,
        onSelect: async () => {
          const ok = await confirmDialog({
            title: t('deleteCollectionConfirm', { name }),
            body: t('deleteCollectionBody'),
            okLabel: t('deleteAction'),
            danger: true
          })
          if (!ok) return
          if (section === `collection:${id}`) setSection('all')
          await window.folio.deleteCollection(id)
        }
      }
    ])
  }

  return (
    <aside className="nav-pane">
      <nav className="nav-scroll">
        {/* the reader's own books; what kind of book is a filter of All, not a place */}
        <NavItem id="home" icon={<IconHome />} label={t('home')} />
        <NavItem id="all" icon={<IconLibrary />} label={t('all')} />
        <NavItem
          id="want"
          icon={<IconWantToRead />}
          label={t('wantToRead')}
          droppable
          onDropBooks={(ids) => ids.forEach((id) => void window.folio.updateBook(id, { wantToRead: true }))}
        />
        <NavItem
          id="finished"
          icon={<IconFinished />}
          label={t('finished')}
          droppable
          onDropBooks={(ids) => void markFinished(ids, t)}
        />
        {/* the free catalogue, books and audiobooks, apart from the reader's own */}
        <div className="nav-divider" role="separator" />
        <NavItem id="store" icon={<IconStore />} label={t('freeBooks')} />
        <div className="nav-header">{t('myCollections')}</div>
        {collections.map((c, i) => (
          <NavItem
            key={c.id}
            id={`collection:${c.id}`}
            icon={<IconCollection />}
            label={c.name}
            onContextMenu={(e) => collectionMenu(e, c.id, c.name)}
            droppable
            onDropBooks={(ids) => void window.folio.addToCollection(c.id, ids)}
            move={{
              drop: (section, below) => moveCollection(collectionIdOf(section as SectionId)!, below ? (collections[i + 1]?.id ?? null) : c.id),
              step: (by) => step(c.id, by)
            }}
          />
        ))}
        <span className="spoken-only" role="status">
          {moved}
        </span>
        <button
          className="nav-item nav-add"
          onClick={async () => {
            const id = await newCollection(t)
            if (id) setSection(`collection:${id}`)
          }}
        >
          <span className="nav-icon">
            <IconPlus />
          </span>
          <span className="nav-label">{t('newCollection')}</span>
        </button>
      </nav>
      <div className="nav-footer">
        <NavItem id="settings" icon={<IconGear />} label={t('settingsTitle')} />
      </div>
    </aside>
  )
}
