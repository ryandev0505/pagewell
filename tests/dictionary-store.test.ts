import { spawn } from 'child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFixture, type Fixture, type Release, serveRelease } from '../e2e/dictionary-fixture'
import { DictionaryStore, type DictionaryStoreOptions } from '../src/main/dictionary-store'
import type { DictionaryFile, DictionaryState } from '../src/shared/dictionary'

let root: string
let dir: string
let fixture: Fixture
let release: Release
let store: DictionaryStore
let heard: DictionaryState[][]

function open(more: Partial<DictionaryStoreOptions> = {}): DictionaryStore {
  heard = []
  store = new DictionaryStore({
    dir,
    files: fixture.files,
    address: release.address,
    fetcher: (url, init) => fetch(url, init),
    online: () => true,
    onChange: (states) => heard.push(states),
    ...more
  })
  return store
}
const zh = (): DictionaryState => store.states()[0]
const inFolder = (): string[] => (existsSync(dir) ? readdirSync(dir) : [])

/** The other program is a PowerShell, which can take several seconds to start on a busy PC. */
const HOLD_LIMIT = 30_000

/** Has another program read the file and share it with no one who would delete or replace it. */
async function hold(path: string): Promise<() => Promise<void>> {
  const script = `$f = [IO.File]::Open('${path}', 'Open', 'Read', 'Read'); 'held'; [Console]::In.ReadLine() | Out-Null; $f.Close()`
  const other = spawn('powershell.exe', ['-NoProfile', '-Command', script], { stdio: ['pipe', 'pipe', 'ignore'] })
  await new Promise<void>((done) => other.stdout.once('data', () => done()))
  return () =>
    new Promise((done) => {
      other.once('exit', () => done())
      other.stdin.end('\n')
    })
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'pagewell-dicts-'))
  dir = join(root, 'dictionaries')
  fixture = buildFixture(join(root, 'built'))
  release = await serveRelease(fixture.packed)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(async () => {
  store.closeAll()
  await release.close()
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('downloading a dictionary', () => {
  it('asks for nothing until told to, then keeps the file and answers from it', async () => {
    open()
    expect(zh()).toEqual({ id: 'zh', installed: false, packedBytes: fixture.files[0].packedBytes, bytes: fixture.files[0].bytes })
    expect(store.lookUp('zh', ['說'])).toEqual({ kind: 'missing' })
    expect(release.asked).toEqual([])

    await store.download('zh')
    expect(zh().installed).toBe(true)
    expect(zh().error).toBeUndefined()
    expect(inFolder()).toEqual(['test-zh.db'])
    expect(store.lookUp('zh', ['說'])).toMatchObject({ kind: 'found', word: '說' })
    expect(store.license('zh')).toContain('The licence of the test dictionary.')
    // only the one asked for
    expect(store.states()[1].installed).toBe(false)
    expect(release.asked).toEqual(['test-zh.db.br'])
    expect(heard[0][0].progress).toBe(0)
    expect(heard.some((states) => states[0].progress === 1)).toBe(true)
  })

  it('is there the next time, and is not downloaded again', async () => {
    await open().download('zh')
    store.closeAll()
    open()
    await store.download('zh')
    expect(store.lookUp('zh', ['不亦']).kind).toBe('found')
    expect(release.asked).toHaveLength(1)
  })

  it('asked for twice at once, comes once', async () => {
    open()
    await Promise.all([store.download('zh'), store.download('zh')])
    expect(release.asked).toHaveLength(1)
    expect(zh().installed).toBe(true)
  })

  it('that is not the file the app knows is refused, and nothing of it is kept', async () => {
    release.answer = 'damaged'
    await open().download('zh')
    expect(zh()).toMatchObject({ installed: false, error: 'damaged' })
    expect(inFolder()).toEqual([])
    // trying again may go well
    release.answer = 'file'
    await store.download('zh')
    expect(zh().installed).toBe(true)
    expect(zh().error).toBeUndefined()
  })

  it.each<[string, (f: DictionaryFile) => DictionaryFile]>([
    ['longer', (f) => ({ ...f, packedBytes: f.packedBytes - 10 })],
    ['shorter', (f) => ({ ...f, packedBytes: f.packedBytes + 10 })],
    ['longer once unpacked', (f) => ({ ...f, bytes: f.bytes - 10 })]
  ])('that is %s than it should be is refused', async (_what, changed) => {
    await open({ files: [changed(fixture.files[0])] }).download('zh')
    expect(zh()).toMatchObject({ installed: false, error: 'damaged' })
    expect(inFolder()).toEqual([])
  })

  it('that is a good file, but not the dictionary asked for, is refused', async () => {
    await open({ files: [{ ...fixture.files[1], id: 'zh' }] }).download('zh')
    expect(zh()).toMatchObject({ installed: false, error: 'damaged' })
    expect(inFolder()).toEqual([])
  })

  it('cancelled half way, leaves nothing behind and no error', async () => {
    release.answer = 'slow'
    open()
    const done = store.download('zh')
    // (what the windows were told: the last of it comes though nothing more does)
    await vi.waitFor(() => expect(heard.at(-1)![0].progress).toBeGreaterThan(0.3))
    expect(inFolder()).toEqual(['test-zh.db.part'])
    await store.cancel('zh')
    await done
    expect(zh()).toEqual({ id: 'zh', installed: false, packedBytes: fixture.files[0].packedBytes, bytes: fixture.files[0].bytes })
    expect(inFolder()).toEqual([])
  })

  it('says when GitHub answers with an error, or not at all', async () => {
    release.answer = 'missing'
    await open().download('zh')
    expect(zh().error).toBe('unreachable')
    await release.close()
    await store.download('zh')
    expect(zh().error).toBe('unreachable')
    release = await serveRelease(fixture.packed)
  })

  it('that is a web page instead, as a Wi-Fi network that wants a sign-in gives, is the connection’s fault', async () => {
    release.answer = 'page'
    await open().download('zh')
    expect(zh()).toMatchObject({ installed: false, error: 'unreachable' })
    expect(inFolder()).toEqual([])
  })

  it('says when there is no network', async () => {
    await open({ online: () => false, fetcher: () => Promise.reject(new Error('net::ERR_FAILED')) }).download('zh')
    expect(zh().error).toBe('offline')
    await open({ fetcher: () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED')) }).download('zh')
    expect(zh().error).toBe('offline')
  })

  it('gives up a download that has stopped coming', async () => {
    release.answer = 'slow'
    await open({ stalledMs: 150 }).download('zh')
    expect(zh()).toMatchObject({ installed: false, error: 'unreachable' })
    expect(inFolder()).toEqual([])
  })

  it('goes nowhere without an address', async () => {
    const fetcher = vi.fn()
    await open({ address: null, fetcher }).download('zh')
    expect(fetcher).not.toHaveBeenCalled()
    expect(zh().error).toBe('unreachable')
  })

  it('says when the folder can’t be made', async () => {
    // (a file is where the folder should be)
    writeFileSync(dir, '')
    await open().download('zh')
    expect(zh().error).toBe('other')
  })
})

describe('a dictionary on this PC', () => {
  it('is removed, though it was just read, and its file goes', async () => {
    await open().download('zh')
    expect(store.lookUp('zh', ['說']).kind).toBe('found')
    expect(await store.remove('zh')).toBe(true)
    expect(inFolder()).toEqual([])
    expect(zh().installed).toBe(false)
    expect(store.lookUp('zh', ['說'])).toEqual({ kind: 'missing' })
    expect(store.license('zh')).toBeNull()
  })

  it('that turns out damaged is put away and offered again', async () => {
    await open().download('zh')
    store.closeAll()
    const path = join(dir, 'test-zh.db')
    const data = readFileSync(path)
    // the pages after the first are wiped: it opens, and can't be read
    data.fill(0xff, 4096)
    writeFileSync(path, data)
    open()
    expect(zh().installed).toBe(true)
    expect(store.lookUp('zh', ['說'])).toEqual({ kind: 'missing' })
    expect(zh()).toMatchObject({ installed: false, error: 'damaged' })
    await vi.waitFor(() => expect(inFolder()).toEqual([]))
    await store.download('zh')
    expect(store.lookUp('zh', ['說']).kind).toBe('found')
  })

  it('held by another program for a moment, as an antivirus does, is waited for', async () => {
    await open().download('zh')
    const letGo = await hold(join(dir, 'test-zh.db'))
    const removed = store.remove('zh')
    setTimeout(letGo, 400)
    expect(await removed).toBe(true)
    expect(inFolder()).toEqual([])
  }, HOLD_LIMIT)

  it('that can’t be deleted says so, and a damaged one can still be downloaded again', async () => {
    await open({ heldMs: 100 }).download('zh')
    store.closeAll()
    const path = join(dir, 'test-zh.db')
    const data = readFileSync(path)
    data.fill(0xff, 4096)
    writeFileSync(path, data)
    const letGo = await hold(path)
    expect(store.lookUp('zh', ['說'])).toEqual({ kind: 'missing' })
    expect(await store.remove('zh')).toBe(false)
    // its file is still there, and it is offered all the same
    expect(inFolder()).toEqual(['test-zh.db'])
    expect(zh()).toMatchObject({ installed: false, error: 'damaged' })
    await letGo()
    await store.download('zh')
    expect(zh().installed).toBe(true)
    expect(store.lookUp('zh', ['說']).kind).toBe('found')
  }, HOLD_LIMIT)

  it('cut short (a full disk, a power cut) does not count as there', async () => {
    await open().download('zh')
    store.closeAll()
    const path = join(dir, 'test-zh.db')
    writeFileSync(path, readFileSync(path).subarray(0, 5000))
    expect(open().states()[0].installed).toBe(false)
  })

  it('stays when the app starts again; what an interrupted download or an older edition left does not', async () => {
    await open().download('en')
    store.closeAll()
    for (const name of ['test-zh.db.part', 'test-zh.db.tmp', 'older-edition.db', 'notes.txt']) writeFileSync(join(dir, name), 'x')
    const letGo = await hold(join(dir, 'older-edition.db'))
    open()
    // (one that is in use waits for the next start, and doesn't stop this one)
    expect(inFolder().sort()).toEqual(['notes.txt', 'older-edition.db', 'test-en.db'])
    await letGo()
    open()
    expect(inFolder().sort()).toEqual(['notes.txt', 'test-en.db'])
  }, HOLD_LIMIT)
})
