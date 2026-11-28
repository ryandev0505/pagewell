import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrateLegacyData, syncTarget } from '../src/main/legacy-data'

let root: string
let oldDir: string
let newDir: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pagewell-legacy-'))
  oldDir = join(root, 'Folio')
  newDir = join(root, 'Pagewell')
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** An old user-data folder with a library, a sync pointer and Chromium leftovers. */
function makeOldProfile(withLocation = true): void {
  mkdirSync(join(oldDir, 'library', 'books'), { recursive: true })
  writeFileSync(join(oldDir, 'library', 'library.json'), '{"books":[]}')
  writeFileSync(join(oldDir, 'library', 'books', 'a.epub'), 'epub-bytes')
  if (withLocation) writeFileSync(join(oldDir, 'library-location.json'), '{"path":"D:\\\\Cloud\\\\Folio Library"}')
  mkdirSync(join(oldDir, 'Cache'))
  writeFileSync(join(oldDir, 'Cache', 'data_0'), 'cache')
}

describe('migrateLegacyData', () => {
  it('copies the library and the sync pointer, and leaves the old folder as it was', () => {
    makeOldProfile()
    expect(migrateLegacyData(oldDir, newDir)).toEqual(['library-location.json', 'library'])
    expect(readFileSync(join(newDir, 'library', 'books', 'a.epub'), 'utf8')).toBe('epub-bytes')
    expect(readFileSync(join(newDir, 'library', 'library.json'), 'utf8')).toBe('{"books":[]}')
    expect(readFileSync(join(newDir, 'library-location.json'), 'utf8')).toContain('Folio Library')
    // Chromium caches stay behind; the old folder is untouched (a backup)
    expect(existsSync(join(newDir, 'Cache'))).toBe(false)
    expect(readFileSync(join(oldDir, 'library', 'books', 'a.epub'), 'utf8')).toBe('epub-bytes')
    expect(existsSync(join(oldDir, 'library-location.json'))).toBe(true)
    expect(readdirSync(newDir).sort()).toEqual(['library', 'library-location.json'])
  })

  it('copies only the library when sync was off', () => {
    makeOldProfile(false)
    expect(migrateLegacyData(oldDir, newDir)).toEqual(['library'])
    expect(existsSync(join(newDir, 'library-location.json'))).toBe(false)
  })

  it('does nothing when there is no old folder', () => {
    expect(migrateLegacyData(oldDir, newDir)).toEqual([])
    expect(existsSync(newDir)).toBe(false)
  })

  it('never overwrites a library the new folder already has', () => {
    makeOldProfile()
    mkdirSync(join(newDir, 'library'), { recursive: true })
    writeFileSync(join(newDir, 'library', 'library.json'), '{"books":["mine"]}')
    expect(migrateLegacyData(oldDir, newDir)).toEqual([])
    expect(readFileSync(join(newDir, 'library', 'library.json'), 'utf8')).toBe('{"books":["mine"]}')
    expect(existsSync(join(newDir, 'library-location.json'))).toBe(false)
  })

  it('never overwrites a sync pointer the new folder already has', () => {
    makeOldProfile()
    mkdirSync(newDir)
    writeFileSync(join(newDir, 'library-location.json'), '{"path":"E:\\\\Mine"}')
    expect(migrateLegacyData(oldDir, newDir)).toEqual([])
    expect(existsSync(join(newDir, 'library'))).toBe(false)
  })

  it('replaces a half-finished copy left by an interrupted start', () => {
    makeOldProfile(false)
    mkdirSync(join(newDir, 'library.migrating'), { recursive: true })
    writeFileSync(join(newDir, 'library.migrating', 'partial'), 'x')
    expect(migrateLegacyData(oldDir, newDir)).toEqual(['library'])
    expect(existsSync(join(newDir, 'library', 'partial'))).toBe(false)
    expect(existsSync(join(newDir, 'library.migrating'))).toBe(false)
  })
})

describe('syncTarget', () => {
  it('creates a Pagewell Library in an empty folder', () => {
    expect(syncTarget(root)).toBe(join(root, 'Pagewell Library'))
  })

  it('joins a library chosen directly', () => {
    writeFileSync(join(root, 'library.json'), '{}')
    expect(syncTarget(root)).toBe(root)
  })

  it('joins the Folio Library another PC made under the earlier name', () => {
    mkdirSync(join(root, 'Folio Library'))
    writeFileSync(join(root, 'Folio Library', 'library.json'), '{}')
    expect(syncTarget(root)).toBe(join(root, 'Folio Library'))
  })

  it('ignores an empty Folio Library folder', () => {
    mkdirSync(join(root, 'Folio Library'))
    expect(syncTarget(root)).toBe(join(root, 'Pagewell Library'))
  })
})
