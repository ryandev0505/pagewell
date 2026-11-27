import { create } from 'zustand'
import type { BookRecord, Collection, ReadingStats } from '@shared/types'
import type { SectionId } from './filter'

interface LibraryUiState {
  loaded: boolean
  books: BookRecord[]
  collections: Collection[]
  section: SectionId
  query: string
  selection: string[]
  importing: boolean
  userName: string
  stats: ReadingStats
  setSection(section: SectionId): void
  setQuery(query: string): void
  setSelection(ids: string[]): void
  toggleSelection(id: string): void
}

export const useLibrary = create<LibraryUiState>((set) => ({
  loaded: false,
  books: [],
  collections: [],
  section: 'home',
  query: '',
  selection: [],
  importing: false,
  userName: '',
  stats: { days: {} },
  // the search box shows the query of the Search page; other pages start without one
  setSection: (section) => set((s) => ({ section, selection: [], query: section === 'search' ? s.query : '' })),
  setQuery: (query) => set({ query }),
  setSelection: (selection) => set({ selection }),
  toggleSelection: (id) =>
    set((s) => ({
      selection: s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]
    }))
}))
