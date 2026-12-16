import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BACKUP_MANIFEST, isBackup, writeBackup, type BackupManifest } from '../src/main/backup'
import { bookKind } from '../src/main/book-kind'
import { closeAllComics } from '../src/main/comic'
import { LibraryStore } from '../src/main/library-store'
import { translate } from '../src/renderer/src/lib/i18n'
import { importSummary } from '../src/renderer/src/library/import-summary'

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
const PICTURE = readFileSync(join(__dirname, '..', 'resources', 'icon.png'))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-kind-'))
})
afterEach(async () => {
  await closeAllComics()
  rmSync(dir, { recursive: true, force: true })
})

const manifest: BackupManifest = { app: 'Pagewell', version: '1.10.0', createdAt: 1, books: 1, includesBooks: true }

async function zipOf(name: string, files: Record<string, Buffer | string>): Promise<string> {
  const zip = new JSZip()
  for (const [path, data] of Object.entries(files)) zip.file(path, data, { createFolders: false })
  const path = join(dir, name)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return path
}

/** A backup as Settings makes one, of a library with a book and its cover. */
async function realBackup(): Promise<string> {
  const store = new LibraryStore(join(dir, 'backed-up'))
  const { added } = await store.importFiles([join(FIXTURES, 'poems.epub')])
  await store.saveCover(added[0].id, PICTURE)
  store.flushAll()
  const path = join(dir, 'Pagewell-backup-2026-12-15-2100.zip')
  await writeBackup(path, manifest, store.backupSources(true))
  return path
}

describe('a Pagewell backup', () => {
  it('is never added as a comic of its covers: not by itself, nor under another name, nor from a folder', async () => {
    const backup = await realBackup()
    expect((await JSZip.loadAsync(readFileSync(backup))).file(/^covers\/.+\.jpg$/)).toHaveLength(1)
    expect(await isBackup(backup)).toBe(true)
    const renamed = join(dir, 'renamed.cbz')
    copyFileSync(backup, renamed)
    const folder = join(dir, 'folder')
    mkdirSync(folder)
    copyFileSync(backup, join(folder, 'backup.zip'))
    copyFileSync(join(FIXTURES, 'paper-moon.zip'), join(folder, 'comic.zip'))

    const store = new LibraryStore(join(dir, 'library'))
    const result = await store.importFiles([backup, renamed, folder])
    expect(result.rejected).toEqual([backup, renamed])
    expect(result.reasons).toEqual({ [backup]: 'backup', [renamed]: 'backup' })
    // (a folder's other files are passed over without a word)
    expect(result.added.map((b) => b.title)).toEqual(['comic'])
  })

  it('is known when it was zipped again by hand, when it is damaged, and when its library is large', async () => {
    const again = await zipOf('again.zip', { 'covers/a.jpg': PICTURE, 'library.json': '{"books":[]}', [BACKUP_MANIFEST]: JSON.stringify(manifest) })
    expect(await bookKind(again)).toEqual({ refused: 'backup' })
    const broken = await zipOf('broken.zip', { [BACKUP_MANIFEST]: Buffer.alloc(2 * 1024 * 1024), 'library.json': '{}', 'covers/a.jpg': PICTURE })
    expect(await bookKind(broken)).toEqual({ refused: 'backup' })
    // with its folder: a restore wouldn't find its manifest, so it isn't sent there
    for (const folder of ['Pagewell-backup/', 'backups\\2026\\']) {
      const foldered = await zipOf('foldered.zip', { [`${folder}covers/a.jpg`]: PICTURE, [`${folder}library.json`]: '{}', [`${folder}${BACKUP_MANIFEST}`]: JSON.stringify(manifest) })
      expect(await bookKind(foldered)).toEqual({ refused: 'unsupported' })
    }
    // more entries than a comic may have
    const large = join(dir, 'large.zip')
    const covers = Array.from({ length: 10_050 }, (_, i) => ({ name: `covers/${i}.jpg`, data: Buffer.from('x') }))
    await writeBackup(large, manifest, [{ name: 'library.json', data: Buffer.from('{"books":[]}') }, ...covers])
    expect(await bookKind(large)).toEqual({ refused: 'backup' })
  }, 30_000)

  it('is not what a comic is taken for', async () => {
    expect(await bookKind(join(FIXTURES, 'manga.cbz'))).toEqual({ format: 'comic', extension: '.cbz' })
    // pictures in a folder called covers, a library.json, another app's manifest
    const other = await zipOf('other.zip', { 'covers/1.png': PICTURE, 'library.json': '{"books":[]}', [BACKUP_MANIFEST]: '{"app":"Another"}' })
    expect(await bookKind(other)).toEqual({ format: 'comic', extension: '.zip' })
    expect(await bookKind(await zipOf('covers.zip', { 'covers/1.png': PICTURE }))).toEqual({ format: 'comic', extension: '.zip' })
  })

  it('is said to be one, and where to restore it, in the names Settings uses', () => {
    const path = 'C:\\Pagewell-backup.zip'
    for (const language of ['zh-TW', 'zh-CN', 'en'] as const) {
      const said = importSummary({ added: [], duplicates: [], rejected: [path], reasons: { [path]: 'backup' } }, (key, vars) => translate(language, key, vars))!
      for (const key of ['settingsTitle', 'yourData', 'restoreLibrary'] as const) expect(said).toContain(translate(language, key))
    }
  })
})
