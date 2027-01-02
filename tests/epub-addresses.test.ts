import { describe, expect, it } from 'vitest'
import { readdress, readdressMarkup, readdressStyles } from '../src/renderer/src/lib/epub-addresses'
import { workSince } from './work'

const files = ['1.png', '2.png', '11.png', '112.png', 'images/a b.jpg', '../fonts/x.ttf', 'style.css', 'a&b.png', 'pic(1).png']
const to = readdress(files, files.map((_, i) => `blob:${i}`))

describe('the addresses of a book’s files', () => {
  it('are each their own, though one name ends as another', () => {
    const page = ['1.png', '2.png', '11.png', '112.png', '21.png'].map((n) => `<img src="${n}" alt="${n}"/>`).join('')
    expect(readdressMarkup(page, to)).toBe(
      '<img src="blob:0" alt="1.png"/><img src="blob:1" alt="2.png"/><img src="blob:2" alt="11.png"/><img src="blob:3" alt="112.png"/><img src="21.png" alt="21.png"/>'
    )
  })

  it('are left alone in the text', () => {
    const page = '<p title="1.png">Put <code>&lt;link href="style.css"/&gt;</code> above 1.png, 5 > 4.</p>'
    expect(readdressMarkup(page, to)).toBe(page)
  })

  it('are known however the book writes them', () => {
    const put = (address: string): string => readdressMarkup(`<img src="${address}"/>`, to)
    for (const [address, found] of [
      ['./1.png', 'blob:0'],
      ['images/../1.png', 'blob:0'],
      ['images/a%20b.jpg', 'blob:4'],
      ['images/a b.jpg', 'blob:4'],
      ['Images/A%20B.JPG', 'blob:4'],
      ['a&amp;b.png', 'blob:7'],
      ['pic(1).png', 'blob:8'],
      ['../fonts/x.ttf', 'blob:5'],
      ['1.png?v=2', 'blob:0'],
      ['1.png#icon', 'blob:0#icon']
    ])
      expect(put(address), address).toBe(`<img src="${found}"/>`)
    // not the book's: another folder's, the web's, a place on the page, a % by itself
    for (const other of ['other/1.png', '../1.png', 'https://example.com/1.png', '#1.png', '', '100%', 'data:image/png;base64,AAAA']) expect(put(other), other).toBe(`<img src="${other}"/>`)
  })

  it('are found in every kind of attribute that has one', () => {
    expect(readdressMarkup('<image xlink:href="1.png" width="3"/><video poster="2.png"><source src="11.png"/></video><object data="1.png"></object>', to)).toBe(
      '<image xlink:href="blob:0" width="3"/><video poster="blob:1"><source src="blob:2"/></video><object data="blob:0"></object>'
    )
    expect(readdressMarkup('<img srcset="1.png 1x, 11.png 2x,2.png" src="1.png"/>', to)).toBe('<img srcset="blob:0 1x, blob:2 2x,blob:1" src="blob:0"/>')
    expect(readdressMarkup('<div style="background: url(&quot;11.png&quot;) no-repeat, url(1.png)">1.png</div>', to)).toBe(
      '<div style="background: url(&quot;blob:2&quot;) no-repeat, url(&quot;blob:0&quot;)">1.png</div>'
    )
    expect(readdressMarkup('<p style="background: image-set(&quot;1.png&quot; 1x)"></p>', to)).toBe('<p style="background: image-set(&quot;blob:0&quot; 1x)"></p>')
    expect(readdressMarkup('<style type="text/css">p { background: url(11.png) }</style><p>url(11.png)</p>', to)).toBe('<style type="text/css">p { background: url("blob:2") }</style><p>url(11.png)</p>')
  })

  it('leave a chapter’s own styles as HTML reads them', () => {
    expect(readdressMarkup('<style type="text/css">div &gt; p { content: "R&amp;D &lt;3" }</style><p>1 &gt; 0</p>', to)).toBe('<style type="text/css">div > p { content: "R&D <3" }</style><p>1 &gt; 0</p>')
    expect(readdressMarkup('<style><![CDATA[ div > p { background: url(1.png) } ]]></style>', to)).toBe('<style> div > p { background: url("blob:0") } </style>')
    expect(readdressMarkup('<style>/*<![CDATA[*/ a > b { margin: 0 } /*]]>*/</style>', to)).toBe('<style>/**/ a > b { margin: 0 } /**/</style>')
  })

  it('are found where the end of a line stands in a value', () => {
    // (XMLSerializer writes it by its number)
    expect(readdressMarkup('<img src="&#10;1.png&#10;"/><img srcset="&#10; 2.png 1x&#10;"/>', to)).toBe('<img src="blob:0"/><img srcset="\n blob:1 1x\n"/>')
    expect(readdressMarkup('<div style="background: #eee&#10;&#9;url(1.png);"></div>', to)).toBe('<div style="background: #eee\n\turl(&quot;blob:0&quot;);"></div>')
  })

  it('are found in a style whose comments have tags in them, and in one put in a comment', () => {
    const guarded = '<style>/*<![CDATA[*/ /* the <p> */ p { background: url(1.png) } @media (100px < width) { a > b { margin: 0 } } /*]]>*/</style>'
    expect(readdressMarkup(guarded, to)).toBe(guarded.replace('url(1.png)', 'url("blob:0")'))
    expect(readdressMarkup('<style><!-- a > b { background: url(1.png) } --></style>', to)).toBe('<style> a > b { background: url("blob:0") } </style>')
    // (a chapter named .html has it as text)
    expect(readdressMarkup('<style>&lt;!-- a &gt; b { margin: 0 } --&gt;</style>', to)).toBe('<style> a > b { margin: 0 } </style>')
    // what stands in a CDATA is written as it is
    expect(readdressMarkup('<style><![CDATA[a { content: "&gt;" }]]> b &gt; c {}</style>', to)).toBe('<style>a { content: "&gt;" } b > c {}</style>')
    // a comment of the chapter stays one
    const comment = '<!-- <style>.a{} --&gt; </style><img src="1.png"/> --><img src="1.png"/>'
    expect(readdressMarkup(comment, to)).toBe(comment.replace(/1\.png"\/>$/, 'blob:0"/>'))
  })

  it('are found after what only looks like the start of a comment or a style', () => {
    const picture = '<p><img src="1.png"/></p>'
    const shown = '<p><img src="blob:0"/></p>'
    for (const before of ['<pre><![CDATA[<!-- a comment starts so ]]></pre>', '<script><![CDATA[ if (a <!--b) c() ]]></script>', '<?x <!-- ?>', '<!-- <?x <![CDATA[ -->', '<style>p { margin: 0 }', '<style/>', '<pre><![CDATA[<style> <?x ]]></pre>'])
      for (const after of ['', '<!-- another -->', '<style>b { margin: 0 }</style>', '<STYLE>b { margin: 0 }</STYLE>']) {
        if (before === '<style>p { margin: 0 }' && after.startsWith('<style')) continue // (all of that is one style)
        expect(readdressMarkup(before + picture + after + picture, to)).toBe(before + shown + after + shown)
      }
    expect(readdressMarkup(`<STYLE>p { background: url(1.png) }</STYLE>${picture}`, to)).toBe(`<STYLE>p { background: url("blob:0") }</STYLE>${shown}`)
  })

  it('make no markup of a style’s text', () => {
    // (a style in an SVG picture is read as markup; and one whose text ends it)
    for (const text of ['&lt;/style&gt;&lt;img src=x onerror=alert(1)&gt;', '&lt;img src=x onerror=alert(1)&gt;', 'p &lt;!-- q', '&lt;?x', '&#60;img src=x&#62;', '&#x3C;img src=x>', '<![CDATA[<img src=x onerror=alert(1)>]]>', '&lt;<![CDATA[]]>img src=x&gt;'])
      for (const page of [`<style>a { content: "${text}" }</style>`, `<svg><style>${text}</style></svg>`]) expect(readdressMarkup(page, to)).toBe(page)
  })

  it('are found in a style sheet', () => {
    expect(readdressStyles(`@import 'style.css'; @import url( style.css );\n@font-face { src: local("x"), url('../fonts/x.ttf') format("truetype"), url(1.png)format("x") }`, to)).toBe(
      `@import "blob:6"; @import url("blob:6");\n@font-face { src: local("x"), url("blob:5") format("truetype"), url("blob:0")format("x") }`
    )
    expect(readdressStyles('@import"style.css";@import url(style.css) print;', to)).toBe('@import"blob:6";@import url("blob:6") print;')
    expect(readdressStyles('a { background: image-set("1.png" 1x, "2.png" type("image/png") 2x), -webkit-image-set(url(11.png) 1x) }', to)).toBe(
      'a { background: image-set("blob:0" 1x, "blob:1" type("image/png") 2x), -webkit-image-set(url("blob:2") 1x) }'
    )
    expect(readdressStyles('a { background: image-set(linear-gradient(rgb(var(--x)), red) 1x, "1.png" 2x) } b { background: url(2.png) }', to)).toBe(
      'a { background: image-set(linear-gradient(rgb(var(--x)), red) 1x, "blob:0" 2x) } b { background: url("blob:1") }'
    )
    expect(readdressStyles('@import/* print */"style.css"; a { mask: url(\'1.png#a"b\') }', to)).toBe('@import/* print */"blob:6"; a { mask: url("blob:0#a%22b") }')
    // (closed by the end of the value)
    expect(readdressMarkup('<p style="background: url(1.png"></p>', to)).toBe('<p style="background: url(&quot;blob:0&quot;)"></p>')
    expect(readdressStyles('a { background: url(images/a b.jpg) } b { background: url( pic(1).png ) }', to)).toBe('a { background: url("blob:4") } b { background: url("blob:8") }')
    expect(readdressStyles('a { content: "1.png"; background: url(data:image/png;base64,AA==) }', to)).toBe('a { content: "1.png"; background: url(data:image/png;base64,AA==) }')
  })

  it('take a time that grows with the chapter, not with its square', () => {
    const started = process.cpuUsage()
    readdressMarkup('<a '.repeat(200_000), to)
    readdressMarkup(`<img src="1.png"/>`.repeat(50_000), to)
    readdressMarkup('<style>'.repeat(5_000), to)
    readdressStyles('url('.repeat(20_000), to)
    readdressStyles('image-set('.repeat(20_000), to)
    readdressStyles(`a { background: image-set(url(data:image/png;base64,${'A'.repeat(8_000_000)}) 1x) }`, to)
    readdressStyles(`@import"${'x'.repeat(200_000)}`, to)
    readdressStyles(`a { src: url(data:font/woff;base64,${'A'.repeat(5_000_000)}) }`, to)
    readdressMarkup(`<style>${'<p '.repeat(100_000)}`, to)
    readdressMarkup(`<style>${'<!-- '.repeat(100_000)}</style>`, to)
    readdressMarkup(`<style>/*<style */${'<!-- '.repeat(100_000)}`, to)
    readdressMarkup('<!-- '.repeat(100_000), to)
    for (const many of [' ', '\n', 'a', '(', '"', "'", 'url(', '\\', ',', '<', '&#10;', '-->', '<![CDATA[', ']]>', '--> ', '<?', '<style>', ')', '()', '/**/'])
      for (const [before, end] of [['url(', '"'], ['url(', ''], ["url('", ''], ['image-set(', ''], ['image-set("', ''], ['@import', ''], ['@import "', '']]) {
        readdressStyles(before + many.repeat(100_000) + end, to)
        readdressMarkup(`<img srcset="${many.replace(/["<]/, '')}${before.replace('"', '')}${many.replace(/["<]/, '').repeat(100_000)}" src="1.png"/>`, to)
        readdressMarkup(`<style>${before}${many.replace('<', '')}${many.replace('<', '').repeat(100_000)}${end}</style>`, to)
      }
    // (1.6 s of work on a fast PC; 9 s with the quickest of these in the square of its length)
    expect(workSince(started)).toBeLessThan(5500)
  })
})
