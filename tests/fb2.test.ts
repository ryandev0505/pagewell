import { readFileSync } from 'fs'
import { join } from 'path'
import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { decodeFb2, fb2ToEpub, readFb2 } from '../src/renderer/src/lib/fb2'
import { safeXml, UnsafeXmlError, type ParseXml } from '../src/renderer/src/lib/xml'

const parse = ((text: string, type: string) => new DOMParser().parseFromString(text, type)) as unknown as ParseXml
const CHEKHOV = new Uint8Array(readFileSync(join(__dirname, '..', 'e2e', 'fixtures', 'chekhov.fb2')))
/** A picture of one dot. */
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const fb2 = (bodies: string, rest = '', info = '<book-title>Book</book-title><lang>en</lang>'): Uint8Array =>
  new TextEncoder().encode(
    '<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">' +
      `<description><title-info>${info}</title-info></description>${bodies}${rest}</FictionBook>`
  )

/** The files of the EPUB made, by name; its chapters and notes as what is in their <body>. */
async function made(bytes: Uint8Array): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(await fb2ToEpub(bytes, 'file name', parse))
  const out: Record<string, string> = {}
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir) continue
    const text = await file.async('string')
    out[path.replace('OEBPS/', '')] = /<body>\n([\s\S]*)<\/body>/.exec(text)?.[1] ?? text
  }
  return out
}

const links = (nav: string): string[][] => [...nav.matchAll(/href="([^"]+)">([^<]+)/g)].map((m) => [m[1], m[2]])

describe('decodeFb2', () => {
  // При in windows-1251, after a first line
  const win1251 = (head: string): Uint8Array => Uint8Array.from([...head].map((c) => c.charCodeAt(0)).concat([0xcf, 0xf0, 0xe8]))

  it('reads a file in the encoding its first line names', () => {
    expect(decodeFb2(win1251('<?xml version="1.0" encoding="windows-1251"?>'))).toMatch(/При$/)
    expect(decodeFb2(win1251("<?xml version='1.0' encoding='WINDOWS-1251' standalone='yes'?>"))).toMatch(/При$/)
    expect(decodeFb2(win1251('<?xml version="1.0" encoding="koi8-r"?>'))).not.toMatch(/При$/)
  })

  it('reads a file that names none, or one unknown, by its bytes', () => {
    expect(decodeFb2(win1251('<FictionBook>'))).toMatch(/При$/)
    expect(decodeFb2(win1251('<?xml version="1.0" encoding="x-none"?>'))).toMatch(/При$/)
    expect(decodeFb2(new TextEncoder().encode('<a>При 頁</a>'))).toBe('<a>При 頁</a>')
  })

  it('reads UTF-16 and a byte order mark', () => {
    const text = '<?xml version="1.0" encoding="utf-16"?><a>頁</a>'
    const le = Buffer.from(text, 'utf16le')
    expect(decodeFb2(new Uint8Array(le))).toBe(text)
    expect(decodeFb2(Uint8Array.from([0xff, 0xfe, ...le]))).toBe(text)
    expect(decodeFb2(Uint8Array.from([0xfe, 0xff, ...Buffer.from(le).swap16()]))).toBe(text)
    expect(decodeFb2(Uint8Array.from([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('<a/>')]))).toBe('<a/>')
  })
})

describe('safeXml', () => {
  it('takes away a DOCTYPE and every entity it declares', () => {
    const laughs = `<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 '&lol;&lol;]>'><!ELEMENT lolz (#PCDATA)>]><lolz>&lol2;</lolz>`
    expect(safeXml(laughs)).toBe('<lolz>&amp;lol2;</lolz>')
    expect(safeXml('<!doctype a SYSTEM "file:///c:/secret>.dtd"><a/>')).toBe('<a/>')
  })

  it('refuses what is left of one', () => {
    expect(() => safeXml('<!DOCTYPE a [<!ENTITY b "c">')).toThrow(UnsafeXmlError)
    expect(() => safeXml('<a/><!ENTITY b "c">')).toThrow(UnsafeXmlError)
  })

  it('writes the named entities of HTML as their characters, and other names and a stray & as text', () => {
    const nbsp = String.fromCharCode(0xa0)
    expect(safeXml('<p>a&nbsp;b &mdash; &lt;&amp;&gt; &#1055; &constructor; R&D</p>')).toBe(
      `<p>a${nbsp}b — &lt;&amp;&gt; &#1055; &amp;constructor; R&amp;D</p>`
    )
  })
})

describe('an FB2 book', () => {
  it('gives its title, authors, language and cover', () => {
    const { metadata, cover } = readFb2(CHEKHOV, parse)
    expect(metadata).toEqual({
      title: 'Толстый и тонкий',
      authors: ['Антон Павлович Чехов'],
      language: 'ru',
      publisher: 'Осколки',
      description: 'Два друга детства встречаются на вокзале.'
    })
    expect(String.fromCharCode(...cover!.subarray(1, 4))).toBe('PNG')
    const two = '<author><nickname>nick</nickname></author><author><last-name>L</last-name><first-name>F</first-name></author>'
    expect(readFb2(fb2('<body/>', '', two), parse).metadata).toMatchObject({ title: undefined, authors: ['nick', 'F L'] })
    expect(() => readFb2(new TextEncoder().encode('<html/>'), parse)).toThrow('Not an FB2 book')
  })

  it('becomes a cover, a title page, a file for each chapter, and its notes', async () => {
    const files = await made(CHEKHOV)
    expect(files['cover.xhtml']).toContain('<img src="images/image0001.png"')
    expect(files['part0001.xhtml']).toContain('<h1>Антон Павлович Чехов<br/>Толстый и тонкий</h1>')
    expect(files['part0001.xhtml']).toContain('<p class="text-author">А. П. Чехов</p>')
    expect(files['part0002.xhtml']).toContain('<section id="ch1">\n<h2>I<br/>На вокзале</h2>')
    expect(files['part0002.xhtml']).toContain('<em>троекратно</em>')
    expect(files['part0002.xhtml']).toContain('<div class="image"><img src="images/image0002.png" alt="Фонарь на платформе"/></div>')
    expect(files['part0003.xhtml']).toContain('<a href="part0002.xhtml#ch1">начало</a>')
    expect(links(files['nav.xhtml'])).toEqual([
      ['part0002.xhtml', 'I На вокзале'],
      ['part0003.xhtml', 'II Две звезды'],
      ['part0004.xhtml', 'Примечания']
    ])
    expect(files['content.opf']).toContain('<dc:language>ru</dc:language>')
    expect(files['images/image0002.png']).toBeTruthy()
  })

  it('has its notes as footnotes, each mark and its note leading to each other', async () => {
    const files = await made(CHEKHOV)
    const [, href, id] = /<sup><a epub:type="noteref" href="([^"]+)" id="([^"]+)">\[2\]<\/a><\/sup>/.exec(files['part0002.xhtml'])!
    expect(href).toBe('part0004.xhtml#n2')
    expect(files['part0004.xhtml']).toContain(
      `<aside epub:type="footnote" id="n2">\n<p><a epub:type="backlink" href="part0002.xhtml#${id}">2</a> Герострат`
    )
  })

  it('takes a link into the notes for a note’s mark when it does not say so, and ids of any kind', async () => {
    const odd = 'note 1&quot;&gt;'
    const files = await made(
      fb2(
        `<body><section><p>a<a l:href="#${odd}">*</a><a l:href="#gone">b</a></p></section></body><body name="notes"><section id="${odd}"><p>The note</p></section></body>`
      )
    )
    const [, id] = /epub:type="noteref" href="part0002\.xhtml#(fb2-\d+)"/.exec(files['part0001.xhtml'])!
    expect(files['part0002.xhtml']).toContain(`<aside epub:type="footnote" id="${id}">\n<p>The note</p>`)
    expect(files['part0001.xhtml']).toContain('</sup>b</p>')
  })

  it('brings in nothing but FB2’s own elements: no script, style or address to load', async () => {
    const svg = btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>')
    const files = await made(
      fb2(
        '<body><section onload="x()"><script>alert(1)</script>' +
          '<p style="x" onclick="x()">t<a l:href="javascript:alert(1)">js</a><a l:href="file://host/x">unc</a><a l:href="https://example.com/?a=1&amp;b=&quot;2">web</a><iframe src="x">f</iframe></p>' +
          '<image l:href="file://host/x.png"/><image l:href="#svg"/><image l:href="#dot"/><p>&lt;img src=x onerror=alert(1)&gt;</p>' +
          '<table><tr><td colspan="2" align="center" onclick="x()">c</td><td colspan="9999999" align="left;background:url(x)">d</td></tr></table></section></body>',
        `<binary id="svg" content-type="image/png">${svg}</binary><binary id="dot" content-type="text/html">${DOT}</binary>`
      )
    )
    const page = files['part0001.xhtml']
    expect(page).not.toMatch(/<(script|iframe|svg)|\son\w+="|javascript:|file:|url\(/)
    expect(page).toContain('<p>tjsunc<a href="https://example.com/?a=1&amp;b=&quot;2">web</a>f</p>')
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(page).toContain('<td colspan="2" style="text-align:center">c</td><td>d</td>')
    expect(page.match(/<img[^>]*>/g)).toEqual([expect.stringMatching(/^<img src="images\/image\d+\.png" alt=""\/>$/)])
    expect(files['content.opf']).toContain('media-type="image/png"')
    expect(files['content.opf']).not.toContain('svg')
  })

  it('gives each chapter of a part a file, and runs short sections on in one', async () => {
    const chapter = (id: string, words: number): string => `<section id="${id}"><title><p>${id}</p></title><p>${'word '.repeat(words)}</p></section>`
    const files = await made(
      fb2(
        `<body><section id="one"><title><p>Part One</p></title>${chapter('a', 2000)}${chapter('b', 2000)}</section>` +
          `<section id="two"><title><p>Part Two</p></title>${chapter('c', 20)}${chapter('d', 20)}</section></body>`
      )
    )
    expect(files['part0001.xhtml']).toBe('<section id="one">\n<h2>Part One</h2>\n</section>\n')
    expect(files['part0002.xhtml']).toMatch(/^<section id="a">\n<h3>a<\/h3>/)
    expect(files['part0004.xhtml']).toMatch(/<section id="c">[\s\S]*<section id="d">/)
    expect(links(files['nav.xhtml'])).toEqual([
      ['part0001.xhtml', 'Part One'],
      ['part0002.xhtml', 'a'],
      ['part0003.xhtml', 'b'],
      ['part0004.xhtml', 'Part Two'],
      ['part0004.xhtml#c', 'c'],
      ['part0004.xhtml#d', 'd']
    ])
  })

  it('lists its sections however deep they are: a chapter in a part of a volume of a book', async () => {
    const within = (titles: string[]): string => (titles.length ? `<section><title><p>${titles[0]}</p></title>${within(titles.slice(1))}</section>` : '<p>Text.</p>')
    const titles = ['Book', 'Volume', 'Part', 'Chapter', 'Scene', 'Beat']
    const files = await made(fb2(`<body>${within(titles)}</body>`))
    expect(links(files['nav.xhtml']).map(([, label]) => label)).toEqual(titles)
    expect(files['nav.xhtml'].match(/<ol>/g)).toHaveLength(titles.length)
  })

  it('cuts a novel in one section into pieces, and keeps all of it', async () => {
    const text = Array.from({ length: 300 }, (_, i) => `<p>${i}: ${'x'.repeat(1000)}</p>`).join('')
    const files = await made(fb2(`<body><section>${text}</section></body>`))
    const parts = Object.keys(files).filter((name) => name.startsWith('part'))
    expect(parts.length).toBeGreaterThan(3)
    const all = parts.map((name) => files[name]).join('')
    expect([...all.matchAll(/<p>(\d+): x/g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 300 }, (_, i) => i))
  })

  it('reads the text of sections one in another once, not once for each', async () => {
    // a megabyte of text inside 250 sections, as a crafted file nests it
    const text = `<p>${'word '.repeat(200)}</p>`.repeat(1000)
    const depth = 250
    let read = 0
    // counts the text read from whole sections
    const counting: ParseXml = (markup, type) => {
      const doc = parse(markup, type)
      for (const el of Array.from(doc.getElementsByTagName('section'))) {
        const whole = el.textContent ?? ''
        Object.defineProperty(el, 'textContent', {
          get: () => {
            read += whole.length
            return whole
          }
        })
      }
      return doc
    }
    const epub = await fb2ToEpub(fb2(`<body>${'<section>'.repeat(depth)}${text}${'</section>'.repeat(depth)}</body>`), 'x', counting)
    // (it was read again at every depth: hundreds of megabytes)
    expect(read).toBeLessThan(5_000_000)
    const zip = await JSZip.loadAsync(epub)
    const parts = await Promise.all(zip.file(/part\d+\.xhtml$/).map((f) => f.async('string')))
    expect(parts.join('').match(/<p>word /g)).toHaveLength(1000)
  })

  it('refuses a book nested thousands deep, and reads one whose paragraphs were never closed', async () => {
    const nested = (tag: string, depth: number): Uint8Array => fb2(`<body><section>${`<${tag}>`.repeat(depth)}<p>deep</p>${`</${tag}>`.repeat(depth)}</section></body>`)
    for (const tag of ['section', 'cite', 'stanza', 'emphasis', 'table', 'unheard-of']) {
      await expect(fb2ToEpub(nested(tag, 5000), 'x', parse), tag).rejects.toThrow('nested too deep')
      expect(() => readFb2(nested(tag, 5000), parse), tag).toThrow('nested too deep')
    }
    // (an HTML parser nests these no deeper than 512)
    expect((await made(nested('p', 505)))['part0001.xhtml']).toContain('deep')
    expect((await made(nested('section', 505)))['part0001.xhtml']).toContain('<p>deep</p>')
    // many elements beside one another are not deep
    expect(readFb2(fb2(`<body><section>${'<p>a <emphasis>b</emphasis></p>'.repeat(5000)}</section></body>`), parse).metadata.title).toBe('Book')
  })

  it('takes apart a quotation too long for a file, and sets quotations in no further than a page has room for', async () => {
    const long = Array.from({ length: 300 }, (_, i) => `<p>${i}: ${'x'.repeat(1000)}</p>`).join('')
    const files = await made(fb2(`<body><section><cite><cite>${long}</cite></cite></section></body>`))
    const parts = Object.keys(files).filter((name) => name.startsWith('part'))
    expect(parts.length).toBeGreaterThan(3)
    expect([...parts.map((name) => files[name]).join('').matchAll(/<p>(\d+): x/g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 300 }, (_, i) => i))
    const nested = await made(fb2(`<body><section>${'<cite>'.repeat(50)}<p>deep</p>${'</cite>'.repeat(50)}<cite><p>after</p></cite></section></body>`))
    expect(nested['part0001.xhtml']).toBe(
      '<section id="fb2-1">\n<blockquote class="cite">\n<blockquote class="cite">\n<p>deep</p>\n</blockquote>\n</blockquote>\n<blockquote class="cite">\n<p>after</p>\n</blockquote>\n</section>\n'
    )
  })

  it('sets poems line by line, and gives a book without a title its file’s', async () => {
    const poem = '<poem><title><p>T</p></title><stanza><v>one</v><v>two</v></stanza><text-author>A</text-author></poem>'
    const files = await made(fb2(`<body><section>${poem}<empty-line/><cite><p>q</p></cite></section></body>`, '', '<lang>en</lang>'))
    expect(files['part0001.xhtml']).toContain(
      '<div class="poem">\n<p class="subtitle">T</p>\n<div class="stanza">\n<p class="v">one</p>\n<p class="v">two</p>\n</div>\n<p class="text-author">A</p>\n</div>\n<div class="empty-line"></div>\n<blockquote class="cite">'
    )
    expect(files['content.opf']).toContain('<dc:title>file name</dc:title>')
  })
})
