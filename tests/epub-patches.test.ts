import { describe, expect, it, vi } from 'vitest'

/** Frames drawn by hand: each call of `frame()` runs the callbacks queued for the next one. */
function frames(): { nextFrame: (done: () => void) => void; frame: () => Promise<void> } {
  let queue: (() => void)[] = []
  return {
    nextFrame: (done) => queue.push(done),
    frame: async () => {
      const run = queue
      queue = []
      for (const done of run) done()
      await new Promise((r) => setTimeout(r, 0))
    }
  }
}

describe('fontsSettled', () => {
  it("waits for a chapter's fonts, which start loading with its first frames", async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { nextFrame, frame } = frames()
    let finish!: () => void
    const fonts = { status: 'loaded', ready: new Promise<void>((r) => (finish = r)) }
    let done = false
    void fontsSettled(fonts, nextFrame).then(() => (done = true))

    // the first frame lays the chapter out in its fonts, which start loading
    await frame()
    fonts.status = 'loading'
    await frame()
    await frame()
    expect(done).toBe(false)

    fonts.status = 'loaded'
    finish()
    await new Promise((r) => setTimeout(r, 0))
    await frame()
    expect(done).toBe(true)
  })

  it('does not wait for a chapter whose fonts are already there', async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { nextFrame, frame } = frames()
    let done = false
    void fontsSettled({ status: 'loaded', ready: Promise.resolve() }, nextFrame).then(() => (done = true))
    // two frames, for the loads its text needs to start
    await frame()
    await frame()
    await frame()
    expect(done).toBe(true)
  })

  it('waits for the faces it asked for, which Chromium reports loading only later', async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { nextFrame, frame } = frames()
    let arrived!: () => void
    const loading = new Promise<void>((r) => (arrived = r))
    let done = false
    void fontsSettled({ status: 'loaded', ready: Promise.resolve() }, nextFrame, loading).then(() => (done = true))
    await frame()
    await frame()
    await frame()
    expect(done).toBe(false)

    arrived()
    await new Promise((r) => setTimeout(r, 0))
    await frame()
    await frame()
    expect(done).toBe(true)
  })

  it('ends with a chapter whose frame was taken away, which has no fonts to wait for', async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await fontsSettled({ status: 'loading', ready: undefined }, (done) => setTimeout(done, 0), Promise.resolve(), 200)
    expect(warned).not.toHaveBeenCalled()
    warned.mockRestore()
  })

  it('gives up on fonts that never arrive', async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const started = Date.now()
    await fontsSettled({ status: 'loading', ready: new Promise(() => undefined) }, (done) => setTimeout(done, 0), undefined, 30)
    // (by the clock: to wait is no work. Far more than the 30 ms it is given, for a busy PC)
    expect(Date.now() - started).toBeLessThan(2500)
  })
})

describe('verticalPageTop', () => {
  it('lines a vertical page up by the page height, not the width', async () => {
    const { verticalPageTop } = await import('../src/renderer/src/reader/engine/epub-patches')
    // 西遊記 at 1.5×: pages 607 high and 1066 wide; epub.js put 6900 at 6396 (6 × 1066)
    expect(verticalPageTop(6900, 607, 64342)).toBe(11 * 607)
    expect(verticalPageTop(607, 607, 64342)).toBe(607)
    expect(verticalPageTop(606.5, 607, 64342)).toBe(0)
  })

  it('keeps to the last page and never goes above the first', async () => {
    const { verticalPageTop } = await import('../src/renderer/src/reader/engine/epub-patches')
    expect(verticalPageTop(64300, 607, 64342)).toBe(64342 - 607)
    expect(verticalPageTop(-20, 607, 64342)).toBe(0)
    expect(verticalPageTop(300, 607, 400)).toBe(0)
    expect(verticalPageTop(300, 0, 400)).toBe(0)
  })
})

/** CSSRule.IMPORT_RULE and CSSRule.FONT_FACE_RULE */
const IMPORT = 3
const FONT_FACE = 5

interface FakeSheet {
  cssRules: { type: number; styleSheet?: FakeSheet | null }[]
}

/** The reader's style in a chapter, which @imports the bundled @font-face rules, not yet arrived. */
function readerStyle(): { sheet: FakeSheet; fonts: FakeSheet; arrive: () => void } {
  const fonts: FakeSheet = { cssRules: [{ type: FONT_FACE }, { type: FONT_FACE }] }
  const imported: { type: number; styleSheet: FakeSheet | null } = { type: IMPORT, styleSheet: null }
  return { sheet: { cssRules: [imported, { type: 1 }] }, fonts, arrive: () => (imported.styleSheet = fonts) }
}

describe('importsArrived', () => {
  it("is false until the stylesheet the reader's style imports is in", async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { sheet, arrive } = readerStyle()
    expect(importsArrived(sheet)).toBe(false)
    arrive()
    expect(importsArrived(sheet)).toBe(true)
  })

  it('looks into the imported sheet for imports of its own', async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { sheet, fonts, arrive } = readerStyle()
    arrive()
    fonts.cssRules.unshift({ type: IMPORT, styleSheet: null })
    expect(importsArrived(sheet)).toBe(false)
  })

  it('takes a sheet whose rules it may not read as arrived', async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const unreadable = {
      get cssRules(): never {
        throw new DOMException('cannot access rules', 'SecurityError')
      }
    }
    expect(importsArrived({ cssRules: [{ type: IMPORT, styleSheet: unreadable }] })).toBe(true)
  })

  it('has nothing to wait for in a chapter without the style', async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    expect(importsArrived(null)).toBe(true)
    expect(importsArrived(undefined)).toBe(true)
  })
})

describe('weightedParts', () => {
  const rule = (selectorText: string, weight: string): CSSRule => ({ selectorText, style: { getPropertyValue: (name: string) => (name === 'font-weight' ? weight : '') } }) as unknown as CSSRule
  const group = (...cssRules: CSSRule[]): CSSRule => ({ cssRules }) as unknown as CSSRule

  it('are the letters, lines and labels a style sheet makes bold or light, and what is so when it is pointed at', async () => {
    const { weightedParts } = await import('../src/renderer/src/reader/engine/epub-patches')
    const of = (selector: string, weight = 'bold'): unknown[] => weightedParts([rule(selector, weight)]).map((part) => [part.selector, part.weight, part.letters])
    expect(of('p::first-letter')).toEqual([['p', 'bold', 4]])
    expect(of('p.lead:first-line', '700')).toEqual([['p.lead', '700', 120]])
    expect(of('.note::before, li::marker', '300')).toEqual([['.note', '300', 0], ['li', '300', 0]])
    expect(of('a:hover, a:focus-visible', 'bolder')).toEqual([['a', '700', 120], ['a', '700', 120]])
    expect(of('a:hover::after', 'lighter')).toEqual([['a', '100', 0]])
    expect(of('::first-letter')).toEqual([['*', 'bold', 4]])
    expect(of('h1::first-letter', 'normal')).toEqual([['h1', 'normal', 4]])
    expect(of('p:is(.a, .b)::before')).toEqual([['p:is(.a, .b)', 'bold', 0]])
    // in a media query, or a sheet it imports; one that may not be read
    expect(weightedParts([group(group(rule('p::before', 'bold'))), { styleSheet: { get cssRules() { throw new Error('SecurityError') } } } as never])).toHaveLength(1)
    // what the dark makes lighter, and in an open chapter only then: all of its text
    const media = (mediaText: string): CSSRule => ({ cssRules: [rule('body', '300')], media: { mediaText } }) as unknown as CSSRule
    expect(weightedParts([media('(prefers-color-scheme: dark)')])).toEqual([{ selector: 'body', weight: '300', letters: Infinity }])
    expect(weightedParts([media('(min-width: 30em)')])).toEqual([])
    // elements tell of their own weight, and other parts have that of their element
    for (const [selector, weight] of [['h1', 'bold'], ['p:first-child', 'bold'], ['.before', 'bold'], ['p::before', ''], ['p::before', 'inherit'], ['p::before', 'var(--weight)']]) expect(of(selector, weight)).toEqual([])
  })
})

describe('lettersOfStyles', () => {
  /** A rule of a style sheet with these properties, or a group with these rules. */
  const rule = (values: Record<string, string>): CSSRule => ({ style: { getPropertyValue: (name: string) => values[name] ?? '' } }) as unknown as CSSRule
  const group = (...cssRules: CSSRule[]): CSSRule => ({ cssRules }) as unknown as CSSRule

  it('finds the words and marks that style sheets put in, wherever they are', async () => {
    const { lettersOfStyles } = await import('../src/renderer/src/reader/engine/epub-patches')
    expect(lettersOfStyles([rule({ content: '"第" counter(n) "回"' }), group(group(rule({ quotes: '"「" "」"' })))])).toBe('第回「」')
    for (const numbered of [{ 'list-style-type': 'cjk-ideographic' }, { content: 'counter(n, trad-chinese-informal)' }, { 'list-style-type': 'cjk-earthly-branch' }]) {
      const letters = lettersOfStyles([rule(numbered)])
      for (const letter of '一十百子亥') expect(letters).toContain(letter)
    }
  })

  it("asks for no Chinese for an English book's numbered headings", async () => {
    const { lettersOfStyles } = await import('../src/renderer/src/reader/engine/epub-patches')
    expect(lettersOfStyles([rule({ content: 'counter(section) ". "' }), rule({ 'list-style-type': 'decimal' }), rule({ content: '"\u00a0Chapter "' })])).toBe('')
  })
})

describe('whenImportsArrive', () => {
  it('waits, frame by frame, for the imported stylesheet', async () => {
    const { whenImportsArrive } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { nextFrame, frame } = frames()
    const { sheet, arrive } = readerStyle()
    let done = false
    void whenImportsArrive(() => sheet, nextFrame).then(() => (done = true))
    await frame()
    await frame()
    expect(done).toBe(false)

    arrive()
    await frame()
    expect(done).toBe(true)
  })

  it('gives up on a stylesheet that never arrives', async () => {
    const { whenImportsArrive } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { sheet } = readerStyle()
    const started = Date.now()
    await whenImportsArrive(() => sheet, (done) => setTimeout(done, 5), 30)
    // (by the clock: to wait is no work. Far more than the 30 ms it is given, for a busy PC)
    expect(Date.now() - started).toBeLessThan(2500)
  })
})

describe('pagedTextWidth', () => {
  it("leaves out what a book puts before the chapter's left edge", async () => {
    const { pagedTextWidth } = await import('../src/renderer/src/reader/engine/epub-patches')
    // Standard Ebooks' imprint: a heading at left: -999em, the text on one page 1124 wide
    expect(pagedTextWidth(-28771, 1078, false)).toBe(1078)
    // a chapter with nothing off the page is measured as epub.js does: from where its text starts
    expect(pagedTextWidth(46, 5574, false)).toBe(5528)
  })

  it('measures a right-to-left chapter, whose pages run to the left, whole', async () => {
    const { pagedTextWidth } = await import('../src/renderer/src/reader/engine/epub-patches')
    expect(pagedTextWidth(-4450, 1078, true)).toBe(5528)
  })
})

interface FakeLocations {
  spine?: unknown
  request?: unknown
  break: number
  total?: number
  _locations?: string[]
  parse(contents: unknown, cfiBase: string): string[]
  generate(chars?: number): Promise<string[]>
}

/**
 * Locations as epub.js makes them for a book whose sections are given: each is in reading order
 * or not, loads (calling `loading` first) or is missing, and parses to two locations.
 */
async function fakeLocations(
  specs: { linear?: boolean; missing?: boolean; loading?: () => void }[],
  unloaded: number[]
): Promise<FakeLocations> {
  const { applyEpubPatches } = await import('../src/renderer/src/reader/engine/epub-patches')
  const { default: Locations } = await import('epubjs/src/locations')
  applyEpubPatches()
  const sections = specs.map(({ linear = true, missing = false, loading }, index) => ({
    linear,
    cfiBase: `/6/${(index + 1) * 2}`,
    load: async () => {
      loading?.()
      if (missing) throw new Error('not in the book')
      return { index }
    },
    unload: () => unloaded.push(index)
  }))
  const locations = Object.create(Locations.prototype) as FakeLocations
  Object.assign(locations, {
    spine: { each: (fn: (section: unknown) => void) => sections.forEach(fn) },
    request: () => undefined,
    break: 150,
    _locations: [],
    _currentCfi: ''
  })
  locations.parse = (_contents, cfiBase) => [`epubcfi(${cfiBase}!/4/2)`, `epubcfi(${cfiBase}!/4/8)`]
  return locations
}

describe('Locations.generate', () => {
  it('reads the sections in reading order, lets each go, and passes over one that is missing, as epub.js does', async () => {
    const unloaded: number[] = []
    const locations = await fakeLocations([{}, { linear: false }, { missing: true }, {}], unloaded)
    expect(await locations.generate(1024)).toEqual(['epubcfi(/6/2!/4/2)', 'epubcfi(/6/2!/4/8)', 'epubcfi(/6/8!/4/2)', 'epubcfi(/6/8!/4/8)'])
    expect(locations.break).toBe(1024)
    expect(locations.total).toBe(3)
    expect(unloaded).toEqual([0, 3])
  })

  it('stops when the book is closed while a section loads', async () => {
    const unloaded: number[] = []
    // epub.js's Locations.destroy, while the second section loads
    const close = (): void => {
      locations.request = undefined
      locations._locations = undefined
    }
    const locations = await fakeLocations([{}, { loading: close }, {}], unloaded)
    expect(await locations.generate(1024)).toEqual([])
    expect(unloaded).toEqual([0])
  })
})
