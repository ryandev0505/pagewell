import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import { isLocked, MAX_ENCRYPTION_XML } from '../src/main/locked'
import { translate } from '../src/renderer/src/lib/i18n'
import { importSummary } from '../src/renderer/src/library/import-summary'
import type { ImportResult } from '../src/shared/types'

// A book bought with DRM was added like any other, and only opening it said that it can't be read.

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-locked-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const write = (name: string, data: Buffer | string): string => {
  const path = join(dir, name)
  writeFileSync(path, data)
  return path
}
/** A fixture's Kindle book with its text marked as encrypted, as a bought one is. */
function lockedKindle(name: string, from = 'alice.azw3'): string {
  const bytes = readFileSync(join(FIXTURES, from))
  bytes.writeUInt16BE(2, bytes.readUInt32BE(78) + 12)
  return write(name, bytes)
}
async function epub(name: string, files: Record<string, string>): Promise<string> {
  const zip = new JSZip()
  for (const [path, text] of Object.entries({ mimetype: 'application/epub+zip', 'OEBPS/ch1.xhtml': name, ...files })) zip.file(path, text)
  return write(name, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}
const encryption = (algorithm: string): string => `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData></encryption>`
const AES = encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc')

describe('a book locked by DRM', () => {
  it('is known by its file: a Kindle book of either kind, one in KFX, an EPUB', async () => {
    expect(await isLocked(lockedKindle('a.azw3'), 'mobi')).toBe(true)
    expect(await isLocked(lockedKindle('a.mobi', 'alice-old.mobi'), 'mobi')).toBe(true)
    expect(await isLocked(write('a.azw', Buffer.concat([Buffer.from([0xea]), Buffer.from('DRMION'), Buffer.alloc(200)])), 'mobi')).toBe(true)
    expect(await isLocked(await epub('adobe.epub', { 'META-INF/encryption.xml': AES }), 'epub')).toBe(true)
    expect(await isLocked(await epub('lcp.epub', { 'META-INF/license.lcpl': '{}' }), 'epub')).toBe(true)
  })

  it('is no other: one sold without, one whose fonts alone are scrambled, a damaged file', async () => {
    for (const name of ['alice.azw3', 'alice.mobi', 'alice-old.mobi']) expect(await isLocked(join(FIXTURES, name), 'mobi'), name).toBe(false)
    expect(await isLocked(join(FIXTURES, 'alice.epub'), 'epub')).toBe(false)
    expect(await isLocked(await epub('fonts.epub', { 'META-INF/encryption.xml': encryption('http://www.idpf.org/2008/embedding') }), 'epub')).toBe(false)
    for (const text of ['', 'PK', 'META-INF/encryption.xml', 'x'.repeat(90)]) {
      expect(await isLocked(write('damaged.epub', text), 'epub')).toBe(false)
      expect(await isLocked(write('damaged.azw3', text), 'mobi')).toBe(false)
    }
    // (cut short in the middle of its first record)
    expect(await isLocked(write('cut.azw3', readFileSync(join(FIXTURES, 'alice.azw3')).subarray(0, 400)), 'mobi')).toBe(false)
    expect(await isLocked(join(dir, 'gone.epub'), 'epub')).toBe(false)
  })

  it("isn't said to be when what says so is larger than any book's, unless another file does", async () => {
    const entry = AES.replace(/^<encryption[^>]*>|<\/encryption>$/g, '')
    const filled = (bytes: number): string => `<encryption>${entry}${' '.repeat(bytes - entry.length - 25)}</encryption>`
    expect(filled(MAX_ENCRYPTION_XML)).toHaveLength(MAX_ENCRYPTION_XML)
    expect(await isLocked(await epub('largest.epub', { 'META-INF/encryption.xml': filled(MAX_ENCRYPTION_XML) }), 'epub')).toBe(true)
    const tooLarge = { 'META-INF/encryption.xml': filled(MAX_ENCRYPTION_XML + 1) }
    expect(await isLocked(await epub('larger.epub', tooLarge), 'epub')).toBe(false)
    expect(await isLocked(await epub('lcp.epub', { ...tooLarge, 'META-INF/license.lcpl': '{}' }), 'epub')).toBe(true)
  })

  it('is added all the same, and keeps saying so; another file in its place is looked at again', async () => {
    const store = new LibraryStore(join(dir, 'library'), 'en')
    const { added } = await store.importFiles([lockedKindle('Bought.azw3'), join(FIXTURES, 'alice.mobi'), await epub('Sold.epub', { 'META-INF/encryption.xml': AES })])
    expect(added.map((b) => [b.title, b.locked])).toEqual([['Bought', true], ['alice', undefined], ['Sold', true]])
    store.flushLibrary()
    const again = new LibraryStore(join(dir, 'library'), 'en')
    expect(again.getBook(added[0].id)!.locked).toBe(true)
    await again.relinkBookFile(added[0].id, join(FIXTURES, 'alice.azw3'))
    expect(again.getBook(added[0].id)!.locked).toBeUndefined()
    await again.relinkBookFile(added[1].id, lockedKindle('Other.mobi', 'alice-old.mobi'))
    expect(again.getBook(added[1].id)!.locked).toBe(true)
  })
})

describe('the message after books are added', () => {
  const book = (title: string, locked?: boolean): ImportResult['added'][number] => ({ title, locked }) as ImportResult['added'][number]
  const said = (...added: ImportResult['added']): string | null =>
    importSummary({ added, duplicates: [], rejected: [] }, (key, vars) => translate('zh-TW', key, vars))

  it('says which are locked, or how many', () => {
    expect(said(book('A'))).toBeNull()
    expect(said(book('A', true))).toBe('《A》有版權保護（DRM），頁頁無法開啟')
    expect(said(book('A'), book('B', true))).toBe('已加入 2 本書；《B》有版權保護（DRM），頁頁無法開啟')
    expect(said(book('A', true), book('B', true), book('C'))).toBe('已加入 3 本書；2 本有版權保護（DRM），頁頁無法開啟')
  })
})
