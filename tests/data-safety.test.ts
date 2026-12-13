import { describe, expect, it } from 'vitest'
import { fileErrorReason, saveFailureOf } from '../src/shared/data-safety'
import {
  backupsToPrune,
  bookDataItemCount,
  isBookDataShape,
  isLibraryShape,
  libraryBookCount,
  mayReplaceBackup,
  packagedPath,
  parseJson
} from '../src/main/library-files'

describe('shape checks', () => {
  it('takes a library.json only when it is an object with a list of books', () => {
    expect(isLibraryShape({ books: [], collections: [], settings: {} })).toBe(true)
    expect(isLibraryShape({ books: [{ id: 'a' }] })).toBe(true)
    // valid JSON of the wrong shape is as damaged as a torn file
    for (const bad of [[], {}, 'text', 42, null, undefined, { books: {} }, { books: [], collections: {} }, { books: [], settings: [] }]) {
      expect(isLibraryShape(bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it("takes a book's data only when it is an object whose lists are lists", () => {
    expect(isBookDataShape({ annotations: [], bookmarks: [] })).toBe(true)
    expect(isBookDataShape({ location: 'epubcfi(/6/2)' })).toBe(true)
    for (const bad of [[], 'x', null, { annotations: {} }, { bookmarks: 'none' }]) {
      expect(isBookDataShape(bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it('counts what a copy holds, and a torn file holds nothing', () => {
    expect(parseJson('{"books":[1,2]')).toBeUndefined()
    expect(libraryBookCount('{"books":[{},{}]}')).toBe(2)
    expect(libraryBookCount('[]')).toBe(0)
    expect(libraryBookCount('{"books":[{}')).toBe(0)
    expect(bookDataItemCount('{"annotations":[{}],"bookmarks":[{},{}]}')).toBe(3)
    expect(bookDataItemCount('')).toBe(0)
  })
})

describe('backups', () => {
  it('never replaces a backup that holds something with a copy that holds nothing', () => {
    expect(mayReplaceBackup(0, 5)).toBe(false)
    expect(mayReplaceBackup(0, 0)).toBe(true)
    expect(mayReplaceBackup(3, 5)).toBe(true)
  })

  it('keeps the newest seven days and ignores other folders', () => {
    const days = ['2026-12-01', '2026-12-13', '2026-12-02', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-09', '2026-12-08', '2026-12-03', 'synced-1a2b3c4d', 'notes']
    expect(backupsToPrune(days, 7)).toEqual(['2026-12-02', '2026-12-01'])
    expect(backupsToPrune(['2026-12-13'], 7)).toEqual([])
  })
})

describe('what a file error means to the reader', () => {
  it('names a full disk, a missing permission, and everything else as unreadable', () => {
    expect(fileErrorReason('ENOSPC')).toBe('diskFull')
    expect(fileErrorReason('EPERM')).toBe('noPermission')
    expect(fileErrorReason('EACCES')).toBe('noPermission')
    for (const code of ['EBUSY', 'ENOENT', 'EIO', 'UNKNOWN', '']) expect(fileErrorReason(code)).toBe('unreadable')
    expect(saveFailureOf('ENOSPC')).toBe('diskFull')
    expect(saveFailureOf('EBUSY')).toBe('other')
  })
})

describe('the library folder of the Microsoft Store version', () => {
  const appData = 'C:\\Users\\Mei\\AppData\\Roaming'
  const local = 'C:\\Users\\Mei\\AppData\\Local'
  const exe = 'C:\\Program Files\\WindowsApps\\12345Ryan.Pagewell_1.9.0.0_x64__8wekyb3d8bbwe\\app\\Pagewell.exe'

  it('is in the private folder of its package', () => {
    expect(packagedPath(`${appData}\\Pagewell\\library`, exe, appData, local)).toBe(
      'C:\\Users\\Mei\\AppData\\Local\\Packages\\12345Ryan.Pagewell_8wekyb3d8bbwe\\LocalCache\\Roaming\\Pagewell\\library'
    )
  })

  it('is where it is for an installed copy, or a library outside AppData', () => {
    expect(packagedPath(`${appData}\\Pagewell\\library`, 'C:\\Users\\Mei\\AppData\\Local\\Programs\\Pagewell\\Pagewell.exe', appData, local)).toBeNull()
    expect(packagedPath('D:\\OneDrive\\Pagewell Library', exe, appData, local)).toBeNull()
  })
})
