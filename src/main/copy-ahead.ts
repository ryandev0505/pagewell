// Copying the files of a library that moves (sync turned on or off): in the background, so the
// app goes on, told of byte by byte, and stopped at once.
import { randomUUID } from 'crypto'
import { createReadStream, createWriteStream, existsSync, renameSync, statSync } from 'fs'
import { copyFile, mkdir, readdir, rm, stat, utimes } from 'fs/promises'
import { join } from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { errorCode } from '../shared/data-safety'
import { sleepSync } from './while-held'

export interface FileToCopy {
  from: string
  to: string
}

export interface Copying {
  signal?: AbortSignal
  /** bytes copied, of all */
  onProgress?: (done: number, total: number) => void
}

/** What a file was as it was copied: another size or time, and it has changed since. */
interface Stamp {
  size: number
  mtimeMs: number
}

const same = (a: Stamp, b: Stamp): boolean => a.size === b.size && a.mtimeMs === b.mtimeMs

/** A file no larger is copied in one go. */
const PIECE = 1024 * 1024

/** What a path is now, or null when there is nothing (any more). */
async function statOf(path: string): Promise<(Stamp & { atime: Date; mtime: Date; isFile(): boolean; isDirectory(): boolean }) | null> {
  try {
    return await stat(path)
  } catch (err) {
    if (errorCode(err) === 'ENOENT') return null
    throw err
  }
}

/** Copies a file, with the time it was last changed; null when it is gone by now (another PC removed the book). */
async function copyOne({ from, to }: FileToCopy, signal: AbortSignal | undefined, onBytes: (n: number) => void): Promise<Stamp | null> {
  const info = await statOf(from)
  if (!info) return null
  try {
    if (info.size <= PIECE) {
      await copyFile(from, to)
      onBytes(info.size)
    } else {
      const count = new Transform({
        transform(piece: Buffer, _encoding, next) {
          onBytes(piece.length)
          next(null, piece)
        }
      })
      const out = createWriteStream(to)
      try {
        await pipeline(createReadStream(from, { highWaterMark: PIECE }), count, out, { signal })
      } finally {
        // (still open, its file could neither be deleted nor written again)
        if (!out.closed) await new Promise<void>((closed) => out.once('close', closed))
      }
    }
    await utimes(to, info.atime, info.mtime)
  } catch (err) {
    if (errorCode(err) !== 'ENOENT' || existsSync(from)) throw err
    await rm(to, { force: true })
    return null
  }
  return { size: info.size, mtimeMs: info.mtimeMs }
}

async function copyFiles(files: FileToCopy[], { signal, onProgress }: Copying, copied: (file: FileToCopy, as: Stamp) => void): Promise<void> {
  let total = 0
  for (const { from } of files) {
    signal?.throwIfAborted()
    total += (await statOf(from))?.size ?? 0
  }
  let done = 0
  onProgress?.(0, total)
  for (const file of files) {
    signal?.throwIfAborted()
    const as = await copyOne(file, signal, (n) => onProgress?.((done += n), Math.max(total, done)))
    if (as) copied(file, as)
  }
}

/** How the name of a file ends that isn't whole: no start takes it for a book without a record (LibraryStore.adoptOrphans). */
export const UNFINISHED = '.part'

/**
 * Book files copied before the library they belong to is merged into another: the merge, which
 * the app stood still for, only renames them.
 */
export class CopiedAhead {
  /** (names of their own: another PC with the same books may be copying them there too) */
  private readonly tag = randomUUID().slice(0, 8)
  private readonly copies = new Map<string, Stamp>()
  private readonly taken = new Set<string>()

  /** Where a file is copied until it is taken. */
  unfinished(to: string): string {
    return `${to}.${this.tag}${UNFINISHED}`
  }

  async copy(files: FileToCopy[], how: Copying = {}): Promise<void> {
    await copyFiles(
      files.map(({ from, to }) => ({ from, to: this.unfinished(to) })),
      how,
      (file, as) => this.copies.set(file.to, as)
    )
  }

  /** Puts a file in its place; false when it has to be copied after all: it changed since, or its copy is gone. */
  take({ from, to }: FileToCopy): boolean {
    if (this.taken.has(to) && existsSync(to)) return true
    const part = this.unfinished(to)
    const as = this.copies.get(part)
    if (!as) return false
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        if (!same(statSync(from), as) || statSync(part).size !== as.size) return false
        renameSync(part, to)
        this.taken.add(to)
        return true
      } catch (err) {
        if (errorCode(err) === 'ENOENT') return false
        // (an antivirus or the search index has the new file open for a moment)
        sleepSync(40 * attempt)
      }
    }
    return false
  }
}

/** Files never copied with a library: half written, or damaged and put aside. */
const LEFT_OUT = /\.(tmp|part|corrupt-\d+)$/

/** Copies a folder, and again what has changed in it since. */
export class FolderCopy {
  private readonly copies = new Map<string, Stamp>()

  constructor(
    private readonly from: string,
    private readonly to: string
  ) {}

  /** Copies what isn't there as it is now; `but`: files of the folder left out. */
  async refresh(but: string[], how: Copying = {}): Promise<void> {
    const files: FileToCopy[] = []
    const look = async (folder: string): Promise<void> => {
      await mkdir(join(this.to, folder), { recursive: true })
      for (const name of await readdir(join(this.from, folder))) {
        how.signal?.throwIfAborted()
        const path = join(folder, name)
        if (LEFT_OUT.test(name) || but.includes(path)) continue
        const info = await statOf(join(this.from, path))
        if (info?.isDirectory()) await look(path)
        else if (info?.isFile()) {
          const as = this.copies.get(join(this.to, path))
          if (!as || !same(as, info)) files.push({ from: join(this.from, path), to: join(this.to, path) })
        }
      }
    }
    await look('')
    await copyFiles(files, how, (file, as) => this.copies.set(file.to, as))
  }
}
