import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { closeEmptyElements, escapeAmpersands, forgivingZip } from '../src/renderer/src/lib/epub-repair'
import { workSince } from './work'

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
    const started = process.cpuUsage()
    closeEmptyElements('<a'.repeat(300_000))
    closeEmptyElements(`<${'a'.repeat(600_000)}`)
    closeEmptyElements(`<a ${'b '.repeat(300_000)}`)
    expect(workSince(started)).toBeLessThan(2000)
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

  it('fails to read a file whose data is damaged, and reads the others', async () => {
    const made = new JSZip()
    made.file('a.xhtml', 'The first chapter. '.repeat(50))
    made.file('b.xhtml', 'The second chapter, one that is no use to anyone. '.repeat(50))
    made.file('c.xhtml', 'The third chapter.')
    const bytes = await made.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    const at = Buffer.from(bytes).indexOf('b.xhtml') + 'b.xhtml'.length
    bytes.fill(0xff, at + 2, at + 30)
    const zip = forgivingZip(await JSZip.loadAsync(bytes))
    await expect(read(zip, 'b.xhtml')).rejects.toThrow('b.xhtml is damaged')
    // (asked again, too)
    await expect(zip.file('b.xhtml')!.async('uint8array')).rejects.toThrow('b.xhtml is damaged')
    expect(await read(zip, 'a.xhtml')).toBe('The first chapter. '.repeat(50))
    expect(await read(zip, 'c.xhtml')).toBe('The third chapter.')
    expect(await read(zip, 'none.xhtml')).toBeUndefined()
  })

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
