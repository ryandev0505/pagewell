import { useState } from 'react'
import { confirmDialog, promptDialog } from '../components/Dialogs'
import {
  IconBooks,
  IconCollection,
  IconFinished,
  IconGear,
  IconAudioStore,
  IconHeadphones,
  IconHome,
  IconLibrary,
  IconPdf,
  IconPlus,
  IconSample,
  IconStore,
  IconWantToRead
} from '../components/Icons'
import { openMenu } from '../components/Menu'
import { useT } from '../lib/app-store'
import { newCollection } from './actions'
import type { SectionId } from './filter'
import { useLibrary } from './library-store'

export const BOOK_DRAG_TYPE = 'application/x-folio-books'

interface NavItemProps {
  id: SectionId
  icon: React.ReactNode
  label: string
  onContextMenu?(e: React.MouseEvent): void
  droppable?: boolean
  onDropBooks?(ids: string[]): void
}

function NavItem({ id, icon, label, onContextMenu, droppable, onDropBooks }: NavItemProps): React.JSX.Element {
  const section = useLibrary((s) => s.section)
  const setSection = useLibrary((s) => s.setSection)
  const [dropTarget, setDropTarget] = useState(false)
  const selected = section === id
  return (
    <button
      className={`nav-item${selected ? ' selected' : ''}${dropTarget ? ' drop-target' : ''}`}
      aria-current={selected ? 'page' : undefined}
      onClick={() => setSection(id)}
      onContextMenu={onContextMenu}
      onDragOver={(e) => {
        if (droppable && e.dataTransfer.types.includes(BOOK_DRAG_TYPE)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDropTarget(true)
        }
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(e) => {
        setDropTarget(false)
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

  const collectionMenu = (e: React.MouseEvent, id: string, name: string): void => {
    e.preventDefault()
    openMenu(e.clientX, e.clientY, [
      {
        label: `${t('rename')}…`,
        onSelect: async () => {
          const value = await promptDialog({ title: t('rename'), defaultValue: name, placeholder: t('collectionName') })
          if (value) await window.folio.renameCollection(id, value)
        }
      },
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
        <NavItem id="home" icon={<IconHome />} label={t('home')} />
        {/* the free catalogues apart from the reader's own books */}
        <div className="nav-header">{t('discover')}</div>
        <NavItem id="store" icon={<IconStore />} label={t('freeBooks')} />
        <NavItem id="audiostore" icon={<IconAudioStore />} label={t('freeAudiobooks')} />
        <div className="nav-header">{t('library')}</div>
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
          onDropBooks={(ids) => ids.forEach((id) => void window.folio.updateBook(id, { finished: true }))}
        />
        <NavItem id="books" icon={<IconBooks />} label={t('books')} />
        <NavItem id="audiobooks" icon={<IconHeadphones />} label={t('audiobooks')} />
        <NavItem id="pdfs" icon={<IconPdf />} label={t('pdfs')} />
        <NavItem id="samples" icon={<IconSample />} label={t('mySamples')} />
        <div className="nav-header">{t('myCollections')}</div>
        {collections.map((c) => (
          <NavItem
            key={c.id}
            id={`collection:${c.id}`}
            icon={<IconCollection />}
            label={c.name}
            onContextMenu={(e) => collectionMenu(e, c.id, c.name)}
            droppable
            onDropBooks={(ids) => void window.folio.addToCollection(c.id, ids)}
          />
        ))}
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
