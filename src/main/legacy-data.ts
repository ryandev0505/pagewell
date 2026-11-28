import { copyFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'fs'
import { join } from 'path'

/**
 * What the app keeps in its user-data folder: the library and, with sync on, the
 * file that points to the synced library. Everything else there is Chromium's
 * (caches, local storage) and is not worth carrying over.
 */
const LOCATION_FILE = 'library-location.json'
const LIBRARY_DIR = 'library'

/**
 * Copies the user's data from the folder an earlier version of the app used (it was
 * called Folio) into the current one. The old folder is left as it was, as a backup.
 * Does nothing when there's no old folder or when the new folder already has either item.
 *
 * Throws when copying fails. The sync pointer is copied first: if the library copy
 * then fails, the books are in the synced folder anyway. Without sync, a failed copy
 * leaves no library in the new folder, so the next start tries again.
 * @returns the items that were copied
 */
export function migrateLegacyData(oldDir: string, newDir: string): string[] {
  if (!existsSync(oldDir)) return []
  if (existsSync(join(newDir, LIBRARY_DIR)) || existsSync(join(newDir, LOCATION_FILE))) return []
  const copied: string[] = []
  if (existsSync(join(oldDir, LOCATION_FILE))) {
    mkdirSync(newDir, { recursive: true })
    copyFileSync(join(oldDir, LOCATION_FILE), join(newDir, LOCATION_FILE))
    copied.push(LOCATION_FILE)
  }
  if (existsSync(join(oldDir, LIBRARY_DIR))) {
    mkdirSync(newDir, { recursive: true })
    // copy next to the target and rename, so an interrupted copy never looks like a library
    const target = join(newDir, LIBRARY_DIR)
    const partial = `${target}.migrating`
    rmSync(partial, { recursive: true, force: true })
    cpSync(join(oldDir, LIBRARY_DIR), partial, { recursive: true })
    renameSync(partial, target)
    copied.push(LIBRARY_DIR)
  }
  return copied
}

/**
 * The library folder to use in a folder chosen for sync: the library another PC
 * made there (the folder itself, or a "Folio Library" from a PC still running the
 * app under its earlier name), or a new "Pagewell Library".
 */
export function syncTarget(chosen: string): string {
  if (existsSync(join(chosen, 'library.json'))) return chosen
  const legacy = join(chosen, 'Folio Library')
  if (existsSync(join(legacy, 'library.json'))) return legacy
  return join(chosen, 'Pagewell Library')
}
