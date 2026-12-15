// The dictionaries' side of the app: where they are kept, the one way they are downloaded, and
// what the windows may ask of them.
import { app, ipcMain, net, session, Session } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import { DICTIONARY_FILES, DICTIONARY_HOSTS, DICTIONARY_RELEASE, type DictionaryFile, type DictionaryId, type DictionaryState, type LookupRequest } from '../shared/dictionary'
import { IPC } from '../shared/types'
import { DictionaryStore } from './dictionary-store'
import { isStoreUrl } from './store-url'

/** More than a reader looks up at once: longer requests are cut. */
const MAX_WORDS = 8
const MAX_LENGTH = 120

/** What a test serves in place of the release: {"address": "http://127.0.0.1:…/", "files": […]}. */
interface TestRelease {
  address: string
  files?: DictionaryFile[]
}

let dictionarySession: Session | null = null

/**
 * The session downloads go through. It refuses every request that leaves https and GitHub's
 * hosts for releases, each hop of a redirect included (a test's own server is let through).
 */
function downloads(testAddress: string | undefined): Session {
  if (!dictionarySession) {
    // (nothing is cached: a file is downloaded once, and kept)
    dictionarySession = session.fromPartition('dictionary-net', { cache: false })
    dictionarySession.webRequest.onBeforeRequest(({ url }, callback) =>
      callback({ cancel: !(isStoreUrl(url, DICTIONARY_HOSTS) || (testAddress && url.startsWith(testAddress))) })
    )
  }
  return dictionarySession
}

const isId = (id: unknown): id is DictionaryId => id === 'zh' || id === 'en'

/**
 * Answers the windows about the dictionaries. A test run never goes online: it downloads from
 * the release PAGEWELL_DICTIONARIES (a JSON file) describes, or from nowhere.
 */
export function registerDictionaries(isTest: boolean, tell: (states: DictionaryState[]) => void): void {
  const testFile = isTest ? process.env.PAGEWELL_DICTIONARIES : undefined
  const test = testFile ? (JSON.parse(readFileSync(testFile, 'utf8')) as TestRelease) : undefined
  const store = new DictionaryStore({
    dir: join(app.getPath('userData'), 'dictionaries'),
    files: test?.files ?? DICTIONARY_FILES,
    address: isTest ? (test?.address ?? null) : DICTIONARY_RELEASE,
    fetcher: (url, init) => downloads(test?.address).fetch(url, init),
    online: () => net.isOnline(),
    onChange: tell
  })

  ipcMain.handle(IPC.dictionaryStates, () => store.states())
  ipcMain.handle(IPC.dictionaryDownload, async (_e, id: unknown) => {
    if (isId(id)) await store.download(id)
  })
  ipcMain.handle(IPC.dictionaryCancel, async (_e, id: unknown) => {
    if (isId(id)) await store.cancel(id)
  })
  ipcMain.handle(IPC.dictionaryRemove, (_e, id: unknown) => {
    if (isId(id)) store.remove(id)
  })
  ipcMain.handle(IPC.dictionaryLicense, (_e, id: unknown) => (isId(id) ? store.license(id) : null))
  ipcMain.handle(IPC.dictionaryLookUp, (_e, raw: unknown) => {
    const req = raw as LookupRequest | null
    if (!req || !isId(req.dictionary) || !Array.isArray(req.words)) throw new Error('Invalid lookup')
    const words = req.words.filter((w): w is string => typeof w === 'string' && !!w.trim() && w.length <= MAX_LENGTH)
    return store.lookUp(req.dictionary, [...new Set(words)].slice(0, MAX_WORDS))
  })
  app.on('will-quit', () => store.closeAll())
}
