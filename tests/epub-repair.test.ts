import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { closeEmptyElements, escapeAmpersands, forgivingZip } from '../src/renderer/src/lib/epub-repair'

describe('closeEmptyElements', () => {
  it('gives an empty element of XHTML the end tag HTML wants', () => {
    expect(closeEmptyElements('<head><title/><script src="a.js" /></head><a id="p1"/>文')).toBe(
      '<head><title></title><script src="a.js" ></script></head><a id="p1"></a>文'
    )
  })

  it('leaves the elements HTML has no end tag for, and everything else', () => {
    const text = '<p>一<br/>二<img src="a.png" alt=""/></p><hr /><link rel="stylesheet" href="s.css"/><p>1 < 2, a/>b</p>'
    expect(closeEmptyElements(text)).toBe(text)
  })

  it('takes a time that grows with the text, not with its square', () => {
    const started = Date.now()
    closeEmptyElements('<a'.repeat(300_000))
    closeEmptyElements(`<${'a'.repeat(600_000)}`)
    closeEmptyElements(`<a ${'b '.repeat(300_000)}`)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})

describe('escapeAmpersands', () => {
  it('escapes an & that starts no entity XML knows', () => {
    expect(escapeAmpersands('春 & 秋 AT&T ?a=1&b=2 前&nbsp;後')).toBe('春 &amp; 秋 AT&amp;T ?a=1&amp;b=2 前&amp;nbsp;後')
  })

  it('leaves the entities XML knows', () => {
    const text = '&amp; &lt; &gt; &quot; &apos; &#160; &#xA0;'
    expect(escapeAmpersands(text)).toBe(text)
  })
})

describe('forgivingZip', () => {
  const read = async (zip: JSZip, path: string): Promise<string | undefined> => zip.file(path)?.async('string')

  it('finds a file whose name is written in another case, the exact name first', async () => {
    const zip = forgivingZip(new JSZip().file('META-INF/container.xml', 'c').file('OEBPS/ch1.xhtml', 'lower').file('OEBPS/CH1.xhtml', 'upper'))
    expect(await read(zip, 'OEBPS/ch1.xhtml')).toBe('lower')
    expect(await read(zip, 'OEBPS/CH1.xhtml')).toBe('upper')
    expect(await read(zip, 'oebps/Ch1.XHTML')).toBeDefined()
    expect(zip.file('OEBPS/ch2.xhtml')).toBeNull()
  })

  it('reads a book zipped along with the folder it was in', async () => {
    const zip = forgivingZip(new JSZip().file('mybook/META-INF/container.xml', 'c').file('mybook/OEBPS/ch1.xhtml', 'text'))
    expect(await read(zip, 'META-INF/container.xml')).toBe('c')
    expect(await read(zip, 'OEBPS/Ch1.xhtml')).toBe('text')
  })
})
