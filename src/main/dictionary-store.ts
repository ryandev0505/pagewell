// Keeps the dictionaries on this PC: downloads one when the reader asks, checks it against the
// SHA-256 the app holds, unpacks it, and removes it. Looking up never goes online.
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, statSync } from 'fs'
import { rename, rm } from 'fs/promises'
import { join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { createBrotliDecompress } from 'zlib'
import { errorCode, saveFailureOf } from '../shared/data-safety'
import type { DictionaryError, DictionaryFile, DictionaryId, DictionaryState, LookupResult } from '../shared/dictionary'
import { type Dictionary, isDamaged, openDictionary } from './dictionary-lookup'

/** A download that has stopped coming for this long is given up. */
const STALLED_MS = 30_000
/** The windows hear of the progress this often, and of the last of it when it stops. */
const REPORT_MS = 100
/** A file just written is often held by an antivirus for a moment: tried again for this long. */
const HELD_MS = 5000

/** Error codes of a file that can't be written, read or replaced (the others are the network's). */
const FILE_ERROR = /^E(ACCES|PERM|ROFS|NOSPC|DQUOT|BUSY|MFILE|NFILE|NOENT|EXIST|NOTDIR|ISDIR|IO)$/

/** Does something to a file, and again while another program holds it. */
async function whileHeld(act: () => Promise<void>, ms: number): Promise<void> {
  const until = Date.now() + ms
  for (let wait = 50; ; wait *= 2) {
    try {
      return await act()
    } catch (err) {
      if (!/^E(BUSY|PERM|ACCES)$/.test(errorCode(err)) || Date.now() + wait > until) throw err
      await new Promise((done) => setTimeout(done, wait))
    }
  }
}

class DictionaryFailure extends Error {
  constructor(readonly reason: DictionaryError, message: string) {
    super(message)
  }
}

export interface DictionaryStoreOptions {
  /** where the files are kept */
  dir: string
  files: DictionaryFile[]
  /** the folder the files are downloaded from; null makes every download fail without going online */
  address: string | null
  fetcher(url: string, init: { signal: AbortSignal }): Promise<Response>
  /** whether the PC has a network at all */
  online(): boolean
  onChange(states: DictionaryState[]): void
  stalledMs?: number
  heldMs?: number
}

/** Passes a stream on while it is no longer than it should be. */
async function* upTo(bytes: number, chunks: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  let seen = 0
  for await (const chunk of chunks) {
    seen += chunk.length
    if (seen > bytes) throw new DictionaryFailure('damaged', `longer than its ${bytes} bytes`)
    yield chunk
  }
  if (seen !== bytes) throw new DictionaryFailure('damaged', `${seen} of its ${bytes} bytes`)
}

export class DictionaryStore {
  private readonly open = new Map<DictionaryId, Dictionary>()
  private readonly jobs = new Map<DictionaryId, { abort: AbortController; done: Promise<void>; progress: number }>()
  private readonly errors = new Map<DictionaryId, DictionaryError>()
  /** found damaged: no longer counted as here, even while its file can't be deleted */
  private readonly damaged = new Set<DictionaryId>()

  constructor(private readonly options: DictionaryStoreOptions) {
    this.tidy()
  }

  /** Removes what a download cut short left, and editions the app no longer reads. */
  private tidy(): void {
    const { dir, files } = this.options
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return // nothing was ever downloaded
    }
    const kept = new Set(files.map((f) => this.name(f)))
    for (const name of names) {
      if (!/\.(db|part|tmp)$/.test(name) || kept.has(name)) continue
      try {
        rmSync(join(dir, name), { force: true })
      } catch (err) {
        console.warn(`${name} is in use: left for the next start`, err)
      }
    }
  }

  private file(id: DictionaryId): DictionaryFile {
    const file = this.options.files.find((f) => f.id === id)
    if (!file) throw new Error(`No dictionary ${String(id)}`)
    return file
  }

  private name(file: DictionaryFile): string {
    return file.file.replace(/\.br$/, '')
  }

  private path(file: DictionaryFile): string {
    return join(this.options.dir, this.name(file))
  }

  private installed(file: DictionaryFile): boolean {
    if (this.damaged.has(file.id)) return false
    try {
      return statSync(this.path(file)).size === file.bytes
    } catch {
      return false
    }
  }

  states(): DictionaryState[] {
    return this.options.files.map((file) => {
      const job = this.jobs.get(file.id)
      const error = this.errors.get(file.id)
      return {
        id: file.id,
        packedBytes: file.packedBytes,
        bytes: file.bytes,
        installed: this.installed(file),
        ...(job ? { progress: job.progress } : {}),
        ...(error ? { error } : {})
      }
    })
  }

  private changed(): void {
    this.options.onChange(this.states())
  }

  /** Downloads a dictionary; asked again while it comes, waits for the same download. */
  download(id: DictionaryId): Promise<void> {
    const file = this.file(id)
    const running = this.jobs.get(id)
    if (running) return running.done
    if (this.installed(file)) return Promise.resolve()
    this.errors.delete(id)
    const job = { abort: new AbortController(), done: Promise.resolve(), progress: 0 }
    this.jobs.set(id, job)
    job.done = this.fetch(file, job)
      .catch((err: unknown) => {
        // (cancelled: nothing to say)
        if (job.abort.signal.aborted && !(job.abort.signal.reason instanceof DictionaryFailure)) return
        const reason = this.reasonFor(job.abort.signal.reason instanceof DictionaryFailure ? job.abort.signal.reason : err)
        console.warn(`Dictionary ${file.file}: ${reason}`, err)
        this.errors.set(id, reason)
      })
      .finally(() => {
        this.jobs.delete(id)
        this.changed()
      })
    this.changed()
    return job.done
  }

  /** Stops a download and leaves nothing of it behind. */
  async cancel(id: DictionaryId): Promise<void> {
    const job = this.jobs.get(id)
    job?.abort.abort()
    await job?.done
  }

  private reasonFor(err: unknown): DictionaryError {
    if (err instanceof DictionaryFailure) return err.reason
    const code = errorCode(err)
    if (FILE_ERROR.test(code)) return saveFailureOf(code)
    if (/^(Z_|ERR_BROTLI|ERR__ERROR_FORMAT)/.test(code) || isDamaged(err)) return 'damaged'
    if (!this.options.online() || /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|NETWORK_)/.test(String(err))) return 'offline'
    return 'unreachable'
  }

  private async fetch(file: DictionaryFile, job: { abort: AbortController; progress: number }): Promise<void> {
    const { dir, address, stalledMs = STALLED_MS, heldMs = HELD_MS } = this.options
    const { signal } = job.abort
    const final = this.path(file)
    const part = `${final}.part`
    const unpacked = `${final}.tmp`
    let stalled: ReturnType<typeof setTimeout> | undefined
    let report: ReturnType<typeof setTimeout> | undefined
    const alive = (): void => {
      clearTimeout(stalled)
      stalled = setTimeout(() => job.abort.abort(new DictionaryFailure('unreachable', `nothing came for ${stalledMs} ms`)), stalledMs)
    }
    try {
      if (!address) throw new DictionaryFailure('unreachable', 'no address to download from')
      mkdirSync(dir, { recursive: true })
      alive()
      const res = await this.options.fetcher(address + file.file, { signal })
      if (!res.ok || !res.body) throw new DictionaryFailure('unreachable', `answered ${res.status}`)
      // (the page of a Wi-Fi network that wants a sign-in first, or of a proxy)
      if (/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) throw new DictionaryFailure('unreachable', 'answered with a web page')
      const hash = createHash('sha256')
      let received = 0
      const progress = async function* (this: DictionaryStore, chunks: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
        for await (const chunk of chunks) {
          alive()
          hash.update(chunk)
          received += chunk.length
          job.progress = Math.min(1, received / file.packedBytes)
          report ??= setTimeout(() => {
            report = undefined
            this.changed()
          }, REPORT_MS)
          yield chunk
        }
      }.bind(this)
      // (TypeScript's web streams and Node's are the same here, under two names)
      const body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0])
      await pipeline(body, progress, (chunks: AsyncIterable<Buffer>) => upTo(file.packedBytes, chunks), createWriteStream(part), { signal })
      clearTimeout(stalled)
      const sum = hash.digest('hex')
      if (sum !== file.sha256) throw new DictionaryFailure('damaged', `SHA-256 ${sum}`)
      job.progress = 1
      this.changed()
      await pipeline(createReadStream(part), createBrotliDecompress(), (chunks: AsyncIterable<Buffer>) => upTo(file.bytes, chunks), createWriteStream(unpacked), { signal })
      // it opens, and is the dictionary it should be
      openDictionary(unpacked, file.id).close()
      signal.throwIfAborted()
      await whileHeld(() => rename(unpacked, final), heldMs)
      this.damaged.delete(file.id)
    } finally {
      clearTimeout(stalled)
      clearTimeout(report)
      for (const path of [part, unpacked]) await rm(path, { force: true }).catch(() => undefined)
    }
  }

  /** Whether it is gone (another program may hold its file). */
  async remove(id: DictionaryId): Promise<boolean> {
    const file = this.file(id)
    this.close(id)
    let gone = true
    try {
      await whileHeld(() => rm(this.path(file), { force: true }), this.options.heldMs ?? HELD_MS)
      this.damaged.delete(id)
    } catch (err) {
      console.warn(`Dictionary ${file.file} could not be removed`, err)
      gone = false
    }
    this.changed()
    return gone
  }

  private close(id: DictionaryId): void {
    this.open.get(id)?.close()
    this.open.delete(id)
  }

  /** Closes the files (Windows keeps an open one from being removed or replaced). */
  closeAll(): void {
    for (const id of [...this.open.keys()]) this.close(id)
  }

  /** Runs on a dictionary that is here; a damaged one is put away, and reported as such. */
  private with<T>(id: DictionaryId, run: (dictionary: Dictionary) => T): T | null {
    const file = this.file(id)
    try {
      let dictionary = this.open.get(id)
      if (!dictionary) {
        if (!this.installed(file)) return null
        dictionary = openDictionary(this.path(file), id)
        this.open.set(id, dictionary)
      }
      return run(dictionary)
    } catch (err) {
      if (!isDamaged(err)) throw err
      console.warn(`Dictionary ${file.file} is damaged`, err)
      this.damaged.add(id)
      this.errors.set(id, 'damaged')
      void this.remove(id)
      return null
    }
  }

  lookUp(id: DictionaryId, words: string[]): LookupResult {
    return this.with(id, (dictionary) => dictionary.lookUp(words)) ?? { kind: 'missing' }
  }

  /** The licence of a dictionary that is here. */
  license(id: DictionaryId): string | null {
    return this.with(id, (dictionary) => dictionary.license())
  }
}
