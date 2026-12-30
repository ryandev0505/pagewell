import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

let dir: string
let store: LibraryStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-refused-'))
  store = new LibraryStore(join(dir, 'library'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))

describe('what can’t be added', () => {
  it('may be named as something every object has', async () => {
    const paths = ['x.constructor', 'x.__proto__', 'x.toString'].map((name) => join(dir, name))
    for (const path of paths) writeFileSync(path, 'hello')
    mkdirSync(join(dir, 'folder'))
    writeFileSync(join(dir, 'folder', 'y.constructor'), 'hello')
    const { added, rejected } = await store.importFiles([...paths, join(dir, 'folder')])
    expect(added).toEqual([])
    expect(rejected).toEqual([...paths, join(dir, 'folder')])
    // (it goes to the library window)
    expect(() => structuredClone(store.getState())).not.toThrow()
  })
})
