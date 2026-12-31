import { describe, expect, it } from 'vitest'
import { chineseName, shortTitle } from '../src/renderer/src/lib/short-title'

describe('a title where there is little room', () => {
  it('stays whole when it fits, and loses its subtitle first', () => {
    expect(shortTitle('海邊的卡夫卡', 14)).toBe('海邊的卡夫卡')
    expect(shortTitle('被討厭的勇氣：自我啟發之父「阿德勒」的教導', 14)).toBe('被討厭的勇氣')
    expect(shortTitle('原子習慣（全球暢銷紀念版本）', 10)).toBe('原子習慣')
    // (one that fits with its subtitle keeps it)
    expect(shortTitle('活著：余華作品', 14)).toBe('活著：余華作品')
  })

  it('is cut when it is long without one, Latin letters being half as wide', () => {
    expect(shortTitle('一個很長很長而且沒有副標題的中文書名', 10)).toBe('一個很長很長而且沒…')
    expect(shortTitle('The Hitchhiker’s Guide', 14)).toBe('The Hitchhiker’s Guide')
    expect(shortTitle('The Hitchhiker’s Guide to the Galaxy', 14)).toBe('The Hitchhiker’s Guide to…')
  })
})

describe('a Chinese author', () => {
  it('is named without the Latin letters in brackets', () => {
    expect(chineseName('馬奎斯（Gabriel García Márquez）')).toBe('馬奎斯')
    expect(chineseName('詹姆斯．克利爾 (James Clear)、蔡世偉譯')).toBe('詹姆斯．克利爾、蔡世偉譯')
    expect(chineseName('曹雪芹（清）')).toBe('曹雪芹（清）')
    expect(chineseName('J. K. Rowling (Author)')).toBe('J. K. Rowling (Author)')
  })
})
