import { isValidElement } from 'react'
import { describe, expect, it } from 'vitest'
import { withAppName } from '../src/renderer/src/components/AppName'

/** The parts as text, with the name kept whole in [brackets]. */
function shown(node: React.ReactNode): string {
  const parts = Array.isArray(node) ? node : [node]
  return parts
    .map((part) => {
      if (!isValidElement(part)) return String(part)
      const { className, children } = part.props as { className: string; children: string }
      expect(className).toBe('app-name')
      return `[${children}]`
    })
    .join('')
}

describe('withAppName', () => {
  it('keeps the name whole in every language', () => {
    expect(shown(withAppName('請先關閉其他電腦上的頁頁，否則它們可能把原本的書櫃再存回來。'))).toBe(
      '請先關閉其他電腦上的[頁頁]，否則它們可能把原本的書櫃再存回來。'
    )
    expect(shown(withAppName('请先关闭其他电脑上的页页。'))).toBe('请先关闭其他电脑上的[页页]。')
    expect(shown(withAppName('Close Pagewell on your other PCs first.'))).toBe('Close [Pagewell] on your other PCs first.')
  })

  it('keeps every mention, at either end', () => {
    expect(shown(withAppName('頁頁會把書櫃合併到這個資料夾；在其他電腦開啟頁頁'))).toBe('[頁頁]會把書櫃合併到這個資料夾；在其他電腦開啟[頁頁]')
  })

  it('leaves text without the name as it is', () => {
    expect(withAppName('書櫃裡還沒有書')).toBe('書櫃裡還沒有書')
  })
})
