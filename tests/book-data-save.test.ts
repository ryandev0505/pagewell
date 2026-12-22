import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../src/shared/types'
import type { Annotation, FolioApi } from '../src/shared/types'

// A save of what is taken from the book file about highlights (their quotes, where they lie) is
// marked `derived`, and the mark reaches the main process's library: the sync that merges (C2)
// stamps no such change.

const bridge = vi.hoisted(() => ({ api: null as unknown, invoke: vi.fn() }))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (_name: string, api: unknown) => (bridge.api = api) },
  ipcRenderer: { invoke: bridge.invoke, on: vi.fn(), removeListener: vi.fn(), send: vi.fn(), sendSync: vi.fn() },
  webUtils: { getPathForFile: () => '' }
}))

describe('a derived save', () => {
  it('is sent to the main process as such', async () => {
    await import('../src/preload/index')
    const api = bridge.api as FolioApi
    const patch = { annotations: [] }
    void api.saveBookData('book', patch, { derived: true })
    expect(bridge.invoke).toHaveBeenLastCalledWith(IPC.saveBookData, 'book', patch, { derived: true })
    void api.saveBookData('book', patch)
    expect(bridge.invoke).toHaveBeenLastCalledWith(IPC.saveBookData, 'book', patch, undefined)
  })

  it('is read in the main process as such, and nothing else is', async () => {
    const { bookDataSave } = await import('../src/main/library-store')
    expect(bookDataSave({ derived: true })).toEqual({ derived: true })
    for (const other of [undefined, null, 'derived', { derived: 'yes' }, { derived: false }, {}]) expect(bookDataSave(other), String(other)).toEqual({})
  })

  describe('in the library', () => {
    let dir: string
    let src: string
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'pagewell-derived-'))
      src = mkdtempSync(join(tmpdir(), 'pagewell-derived-src-'))
    })
    afterEach(() => {
      for (const d of [dir, src]) rmSync(d, { recursive: true, force: true })
    })

    // (that a highlight's updatedAt stays is the reader's doing: reader-store.test.ts)
    it('saves the change as any other', async () => {
      const { LibraryStore } = await import('../src/main/library-store')
      const store = new LibraryStore(dir, 'en')
      mkdirSync(src, { recursive: true })
      const path = join(src, 'Alice.epub')
      writeFileSync(path, 'alice')
      const { added } = await store.importFiles([path])
      const id = added[0].id
      const mark: Annotation = { id: 'h', color: 'yellow', cfi: 'epubcfi(/6/8!/4/2,/1:0,/1:5)', text: 'Alice', createdAt: 1, updatedAt: 1 }
      store.saveBookData(id, { annotations: [mark] })
      const quoted = { ...mark, quote: { exact: 'Alice', prefix: '', suffix: ' was' }, anchoredIn: 'f/4' }
      store.saveBookData(id, { annotations: [quoted] }, { derived: true })
      store.flushBookData(id)
      expect(new LibraryStore(dir, 'en').getBookData(id).annotations).toEqual([quoted])
      await store.close?.()
    })
  })
})
