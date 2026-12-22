import { describe, expect, it } from 'vitest'
import { readdress, readdressMarkup, readdressStyles } from '../src/renderer/src/lib/epub-addresses'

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
    expect(readdressMarkup('<style type="text/css">p { background: url(11.png) }</style><p>url(11.png)</p>', to)).toBe('<style type="text/css">p { background: url("blob:2") }</style><p>url(11.png)</p>')
  })

  it('leave a chapter’s own styles as HTML reads them', () => {
    expect(readdressMarkup('<style type="text/css">div &gt; p { content: "R&amp;D &lt;3" }</style><p>1 &gt; 0</p>', to)).toBe('<style type="text/css">div > p { content: "R&D <3" }</style><p>1 &gt; 0</p>')
    expect(readdressMarkup('<style><![CDATA[ div > p { background: url(1.png) } ]]></style>', to)).toBe('<style> div > p { background: url("blob:0") } </style>')
    expect(readdressMarkup('<style>/*<![CDATA[*/ a > b { margin: 0 } /*]]>*/</style>', to)).toBe('<style>/**/ a > b { margin: 0 } /**/</style>')
  })

  it('make no markup of a style’s text', () => {
    // (a style in an SVG picture is read as markup; and one whose text ends it)
    for (const text of ['&lt;/style&gt;&lt;img src=x onerror=alert(1)&gt;', '&lt;img src=x onerror=alert(1)&gt;', '&lt;!--', '&lt;?x', '<![CDATA[<img src=x onerror=alert(1)>]]>', '&lt;<![CDATA[]]>img src=x&gt;'])
      for (const page of [`<style>a { content: "${text}" }</style>`, `<svg><style>${text}</style></svg>`]) expect(readdressMarkup(page, to)).toBe(page)
  })

  it('are found in a style sheet', () => {
    expect(readdressStyles(`@import 'style.css'; @import url( style.css );\n@font-face { src: local("x"), url('../fonts/x.ttf') format("truetype"), url(1.png)format("x") }`, to)).toBe(
      `@import "blob:6"; @import url("blob:6");\n@font-face { src: local("x"), url("blob:5") format("truetype"), url("blob:0")format("x") }`
    )
    expect(readdressStyles('a { content: "1.png"; background: url(data:image/png;base64,AA==) }', to)).toBe('a { content: "1.png"; background: url(data:image/png;base64,AA==) }')
  })

  it('take a time that grows with the chapter, not with its square', () => {
    const started = Date.now()
    readdressMarkup('<a '.repeat(200_000), to)
    readdressMarkup(`<img src="1.png"/>`.repeat(50_000), to)
    readdressMarkup('<style>'.repeat(5_000), to)
    readdressStyles('url('.repeat(20_000), to)
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
