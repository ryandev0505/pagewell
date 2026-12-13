import { create } from 'zustand'
import type { BookRecord, Collection, ReadingStats } from '@shared/types'
import type { BookKind, SectionId } from './filter'

interface LibraryUiState {
  loaded: boolean
  books: BookRecord[]
  collections: Collection[]
  section: SectionId
  /** All, shown whole or one kind of book */
  kind: BookKind | null
  /** Free books: its books or its audiobooks */
  storeTab: 'books' | 'audio'
  query: string
  selection: string[]
  /** where Shift+click selects from: the book last chosen with Ctrl+click or Space */
  anchor: string | null
  importing: boolean
  userName: string
  stats: ReadingStats
  setSection(section: SectionId): void
  setKind(kind: BookKind | null): void
  setStoreTab(tab: 'books' | 'audio'): void
  setQuery(query: string): void
  setSelection(ids: string[]): void
  toggleSelection(id: string): void
  setAnchor(id: string | null): void
}

export const useLibrary = create<LibraryUiState>((set) => ({
  loaded: false,
  books: [],
  collections: [],
  section: 'home',
  kind: null,
  storeTab: 'books',
  query: '',
  selection: [],
  anchor: null,
  importing: false,
  userName: '',
  stats: { days: {} },
  // the search box shows the query of the Search page; other pages start without one
  setSection: (section) => set((s) => ({ section, selection: [], anchor: null, kind: null, query: section === 'search' ? s.query : '' })),
  setKind: (kind) => set({ kind, selection: [] }),
  setStoreTab: (storeTab) => set({ storeTab }),
  setQuery: (query) => set({ query }),
  setSelection: (selection) => set({ selection }),
  setAnchor: (anchor) => set({ anchor }),
  toggleSelection: (id) =>
    set((s) => ({
      selection: s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]
    }))
}))
