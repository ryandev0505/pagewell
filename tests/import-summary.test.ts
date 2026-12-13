import { describe, expect, it } from 'vitest'
import type { ImportResult } from '../src/shared/types'
import { translate } from '../src/renderer/src/lib/i18n'
import { importSummary } from '../src/renderer/src/library/import-summary'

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
})
