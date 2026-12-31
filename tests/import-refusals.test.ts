import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

const PICTURE = readFileSync(join(__dirname, '..', 'resources', 'icon.png'))
let dir: string
let store: LibraryStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-refused-'))
  store = new LibraryStore(join(dir, 'library'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))

describe('what can’t be added', () => {
  it('is told of by what it is, for the reader to know what to do', async () => {
    const write = (name: string, data: Buffer | string = 'x'): string => {
      mkdirSync(join(dir, name, '..'), { recursive: true })
      writeFileSync(join(dir, name), data)
      return join(dir, name)
    }
    const [rar, seven, ticket, word] = [write('漫畫 01.rar'), write('漫畫 02.7Z'), write('URLLink.acsm'), write('小說.docx')]
    const [half, halfZip] = [write('下載一半.epub', ''), write('下載一半.zip', '')]
    write(join('scans', '001.jpg'), PICTURE)
    write(join('scans', '校對.docx'))
    write(join('nothing', 'notes.docx'))
    const [scans, nothing] = ['scans', 'nothing'].map((name) => join(dir, name))
    const { added, reasons } = await store.importFiles([rar, seven, ticket, word, half, halfZip, scans, nothing])
    expect(added).toEqual([])
    expect(reasons).toEqual({ [rar]: 'archive', [seven]: 'archive', [ticket]: 'ticket', [word]: 'unsupported', [half]: 'empty', [halfZip]: 'empty', [scans]: 'pictureFolder', [nothing]: 'noBooks' })
  })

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
