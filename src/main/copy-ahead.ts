// Book files copied before the library they belong to is merged into another, or brought back
// from a sync folder. All of a large library, or files a cloud drive has yet to download, took
// minutes to copy, and the app stood still meanwhile: the merge copies one file after another
// in the main process. Copied ahead, they are only renamed by it.
import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'fs'
import { stat } from 'fs/promises'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { errorCode } from '../shared/data-safety'

export interface FileToCopy {
  from: string
  to: string
}

/**
 * Files copied ahead, each as an unfinished copy (`.part`) beside its place: were the app ended
 * before the merge, no start would take them for books without a record (LibraryStore.adoptOrphans).
 */
export class CopiedAhead {
  /** by the place they are for: the size and the time of the file as it was copied */
  private readonly files = new Map<string, { size: number; mtimeMs: number }>()

  async copy({ from, to }: FileToCopy, signal: AbortSignal | undefined, onBytes: (n: number) => void): Promise<void> {
    const { size, mtimeMs } = await stat(from)
    this.files.set(to, { size, mtimeMs })
    const count = new Transform({
      transform(chunk: Buffer, _encoding, next) {
        onBytes(chunk.length)
        next(null, chunk)
      }
    })
    await pipeline(createReadStream(from, { highWaterMark: 1024 * 1024 }), count, createWriteStream(`${to}.part`), { signal })
  }

  /** Puts a file in its place; false when it has to be copied after all: it changed since, or its copy is gone. */
  take({ from, to }: FileToCopy): boolean {
    const copied = this.files.get(to)
    if (!copied) return false
    this.files.delete(to)
    try {
      const now = statSync(from)
      if (now.size === copied.size && now.mtimeMs === copied.mtimeMs && statSync(`${to}.part`).size === copied.size) {
        renameSync(`${to}.part`, to)
        return true
      }
    } catch {
      // (gone, or held by another program)
    }
    rmSync(`${to}.part`, { force: true })
    return false
  }

  /** Deletes the copies that weren't taken. */
  discard(): void {
    for (const to of this.files.keys()) {
      try {
        rmSync(`${to}.part`, { force: true })
      } catch {
        // (held by another program: the next start with this folder deletes it)
      }
    }
    this.files.clear()
  }
}

/** Copies files ahead, telling how many bytes of all are done. Cancelled, or when one fails, it leaves none. */
export async function copyAhead(
  files: FileToCopy[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}
): Promise<CopiedAhead> {
  const ahead = new CopiedAhead()
  try {
    let total = 0
    const there: FileToCopy[] = []
    for (const file of files) {
      signal?.throwIfAborted()
      try {
        total += (await stat(file.from)).size
        there.push(file)
      } catch (err) {
        // (a book removed meanwhile)
        if (errorCode(err) !== 'ENOENT') throw err
      }
    }
    let done = 0
    for (const file of there) {
      await ahead.copy(file, signal, (n) => onProgress?.((done += n), Math.max(total, done)))
    }
    return ahead
  } catch (err) {
    ahead.discard()
    throw err
  }
}
