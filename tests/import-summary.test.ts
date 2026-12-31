import { describe, expect, it } from 'vitest'
import type { ImportResult } from '../src/shared/types'
import { translate } from '../src/renderer/src/lib/i18n'
import { importSummary, togetherImported } from '../src/renderer/src/library/import-summary'

describe('what an import says', () => {
  const book = (title: string): ImportResult['added'][number] => ({ title }) as ImportResult['added'][number]
  const zh = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>): string => translate('zh-TW', key, vars)
  const en = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>): string => translate('en', key, vars)

  it('counts what was added and what was there, and says why each file failed', () => {
    const result: ImportResult = {
      added: Array.from({ length: 287 }, (_, i) => book(`b${i}`)),
      duplicates: [book('a'), book('b'), book('c')],
      rejected: ['C:\\novels\\notes.docx', 'C:\\novels\\big.epub'],
      reasons: { 'C:\\novels\\notes.docx': 'unsupported', 'C:\\novels\\big.epub': 'diskFull' }
    }
    expect(importSummary(result, zh)).toBe('已加入 287 本書；3 本已在書櫃；2 個檔案無法加入：notes.docx（不支援的格式）、big.epub（磁碟已滿）')
    expect(importSummary(result, en)).toBe(
      'Added 287 books. 3 were already in your library. 2 files couldn’t be added: notes.docx (unsupported format), big.epub (disk full)'
    )
  })

  it('names three failed files and counts the rest; one book added says nothing', () => {
    const rejected = ['a.fb2', 'b.fb2', 'c.fb2', 'd.fb2', 'e.fb2']
    expect(importSummary({ added: [], duplicates: [], rejected }, zh)).toBe(
      '5 個檔案無法加入：a.fb2（不支援的格式）、b.fb2（不支援的格式）、c.fb2（不支援的格式）、等 2 個'
    )
    expect(importSummary({ added: [book('x')], duplicates: [], rejected: [] }, zh)).toBeNull()
    expect(importSummary({ added: [], duplicates: [book('Alice')], rejected: [] }, en)).toBe('“Alice” is already in your library')
    expect(importSummary({ added: [], duplicates: [], rejected: ['C:\\books\\金庸'], reasons: { 'C:\\books\\金庸': 'noBooks' } }, zh)).toBe(
      '1 個檔案無法加入：金庸（資料夾裡沒有書）'
    )
  })

  it('names the kind of comic archive that is not read, and what to turn it into', () => {
    const result: ImportResult = {
      added: [],
      duplicates: [],
      rejected: ['C:\\c\\scan.cbr', 'C:\\c\\old.CB7', 'C:\\c\\empty.cbz'],
      reasons: { 'C:\\c\\scan.cbr': 'comicArchive', 'C:\\c\\old.CB7': 'comicArchive', 'C:\\c\\empty.cbz': 'noPictures' }
    }
    expect(importSummary(result, zh)).toBe('3 個檔案無法加入：scan.cbr（不支援 CBR，請先轉成 CBZ）、old.CB7（不支援 CB7，請先轉成 CBZ）、empty.cbz（裡面沒有能顯示的圖片）')
    expect(importSummary(result, en)).toContain('scan.cbr (CBR isn’t supported; convert it to CBZ)')
    // one that is called a CBZ already
    const called: ImportResult = { added: [], duplicates: [], rejected: ['C:\\c\\scan.CBZ'], reasons: { 'C:\\c\\scan.CBZ': 'comicArchive' } }
    expect(importSummary(called, zh)).toBe('1 個檔案無法加入：scan.CBZ（其實是 RAR 或 7-Zip 檔，請先轉成真正的 CBZ）')
    expect(importSummary(called, en)).toContain('scan.CBZ (really a RAR or 7-Zip file; convert it to a true CBZ)')
  })

  it('says what to do with an archive, a folder of pictures, a ticket for a book and an empty file', () => {
    const files = { 'C:\\d\\漫畫 01.rar': 'archive', 'C:\\d\\掃描': 'pictureFolder', 'C:\\d\\URLLink.acsm': 'ticket' } as const
    const result: ImportResult = { added: [], duplicates: [], rejected: Object.keys(files), reasons: files }
    expect(importSummary(result, zh)).toBe('3 個檔案無法加入：漫畫 01.rar（不支援 RAR，請先解壓縮）、掃描（裡面沒有書；要加入漫畫，請直接拖漫畫自己的資料夾）、URLLink.acsm（這是版權保護（DRM）書籍的下載憑證，不是書）')
    expect(importSummary({ ...result, rejected: ['C:\\d\\half.epub'], reasons: { 'C:\\d\\half.epub': 'empty' } }, en)).toContain('half.epub (the file is empty; it may not have finished downloading)')
  })

  it('tells several imports as one, each file once', () => {
    const numbered = (id: string): ImportResult['added'][number] => ({ id, title: id }) as ImportResult['added'][number]
    const together = togetherImported([
      { added: [numbered('1')], duplicates: [], rejected: ['C:\\a.zip'], reasons: { 'C:\\a.zip': 'unsupported' } },
      { added: [], duplicates: [numbered('2')], rejected: ['C:\\b.zip'], reasons: { 'C:\\b.zip': 'backup' }, limited: 10 },
      // the first file again
      { added: [], duplicates: [], rejected: ['C:\\a.zip'], reasons: { 'C:\\a.zip': 'unsupported' } }
    ])
    expect(together).toEqual({
      added: [numbered('1')],
      duplicates: [numbered('2')],
      rejected: ['C:\\a.zip', 'C:\\b.zip'],
      reasons: { 'C:\\a.zip': 'unsupported', 'C:\\b.zip': 'backup' },
      limited: 10
    })
    expect(togetherImported([{ added: [], duplicates: [], rejected: ['a'] }])).toEqual({ added: [], duplicates: [], rejected: ['a'], reasons: {} })
  })

  it('says when a folder held more books than one import takes', () => {
    const result: ImportResult = { added: [book('x')], duplicates: [], rejected: [], limited: 10_000 }
    expect(importSummary(result, zh)).toBe('一次最多加入 10,000 本書，資料夾裡其餘的書沒有加入')
    expect(importSummary({ ...result, added: [book('x'), book('y')] }, en)).toBe(
      'Added 2 books. One import takes at most 10,000 books, so the rest of the folder wasn’t added'
    )
    // counts in one message are written alike
    const all = Array.from({ length: 10_000 }, (_, i) => book(`b${i}`))
    expect(importSummary({ ...result, added: all }, zh)).toBe('已加入 10,000 本書；一次最多加入 10,000 本書，資料夾裡其餘的書沒有加入')
  })
})
