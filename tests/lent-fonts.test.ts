import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The faces are the window's: a chapter that is laid out has the browser load those it lacks, but
// isn't told when they have loaded. Which chapter gets which face anew, and when.

class Face {
  status = 'unloaded'
  loaded: Promise<this>
  private done!: () => void
  constructor(readonly family: string, readonly src: string) {
    this.loaded = new Promise((resolve) => (this.done = () => resolve(this)))
  }
  begin(): void {
    if (this.status === 'unloaded') this.status = 'loading'
  }
  arrive(): void {
    this.status = 'loaded'
    this.done()
  }
}

const FAMILY = 'Folio Noto Serif TC'
/** the window's faces, by the letter each has */
const faces = new Map<string, Face>()

interface Chapter {
  doc: Document
  /** the letters its layout needs: those not loaded are begun, as Chromium does */
  needs: string
  /** the letters whose faces it was given anew, in order */
  anew: string[]
}

function chapter(needs = ''): Chapter {
  const given: string[] = []
  const own = new Set<Face>()
  const letterOf = (face: Face): string => [...faces].find(([, f]) => f === face)![0]
  const made: Chapter = {
    needs,
    anew: given,
    doc: {
      fonts: {
        add: (face: Face) => own.add(face),
        delete: (face: Face) => {
          given.push(letterOf(face))
          return own.delete(face)
        },
        clear: () => own.clear(),
        load: async (_font: string, letters: string) => {
          for (const letter of letters) faces.get(letter)?.begin()
          return Promise.all([...letters].map((letter) => faces.get(letter)?.loaded))
        }
      },
      body: {
        get offsetHeight() {
          for (const letter of made.needs) faces.get(letter)!.begin()
          return 1
        }
      }
    } as unknown as Document
  }
  return made
}

describe('faces lent to chapters', () => {
  let lent: typeof import('../src/renderer/src/reader/engine/lent-fonts')

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    faces.clear()
    const rules = [...'天地玄黃'].map((letter) => ({ type: 5, style: Object.assign([], { getPropertyValue: (name: string) => ({ 'font-family': `'${FAMILY}'`, src: letter })[name] ?? '' }) }))
    vi.stubGlobal('CSSRule', { FONT_FACE_RULE: 5 })
    vi.stubGlobal('FontFace', class extends Face {
      constructor(family: string, src: string) {
        super(family, src)
        faces.set(src, this)
      }
    })
    vi.stubGlobal('location', { href: 'http://localhost/reader.html' })
    vi.stubGlobal('document', {
      baseURI: 'http://localhost/reader.html',
      createElement: () => ({ sheet: { cssRules: rules }, remove: () => undefined }),
      head: { append: (link: { onload(): void }) => link.onload() }
    })
    lent = await import('../src/renderer/src/reader/engine/lent-fonts')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const lend = async (...chapters: Chapter[]): Promise<void> => {
    for (const { doc } of chapters) lent.lendFonts(doc, `font-family: '${FAMILY}'`)
    await Promise.all(chapters.map(({ doc }) => lent.fontsLent(doc)))
  }
  const later = (): Promise<unknown> => vi.advanceTimersByTimeAsync(100)

  it('come to the first layout of a chapter that turned out to need them, and it waits for them', async () => {
    const one = chapter('天地')
    await lend(one)
    const asked = lent.askFor(one.doc, [['400 16px serif', '天']])
    faces.get('天')!.arrive()
    await asked
    let shown = false
    const missed = lent.loadMissed(one.doc).then(() => (shown = true))
    await later()
    expect(shown).toBe(false)
    faces.get('地')!.arrive()
    await missed
    // (not the one it had asked for, in which it is laid out already)
    expect(one.anew).toEqual(['地'])
    await later()
    expect(one.anew).toEqual(['地'])
  })

  it('come to each of two chapters that need one at the same time, whichever began to load it', async () => {
    const [one, two, three] = [chapter('地'), chapter('地'), chapter('玄')]
    await lend(one, two, three)
    const shown = [lent.loadMissed(one.doc), lent.askFor(three.doc, [['400 16px serif', '玄']]), lent.loadMissed(two.doc)]
    for (const letter of '地玄') faces.get(letter)!.arrive()
    await Promise.all(shown)
    expect(one.anew).toEqual(['地'])
    expect(two.anew).toContain('地')
  })

  it('come to a chapter that needs them later, but not those another had asked for', async () => {
    const [one, two] = [chapter(), chapter()]
    await lend(one, two)
    await lent.loadMissed(one.doc)
    // the next chapter asks for its own, while the one shown goes dark, and needs a lighter one
    const asked = lent.askFor(two.doc, [['400 16px serif', '玄']])
    faces.get('黃')!.begin()
    for (const letter of '玄黃') faces.get(letter)!.arrive()
    await asked
    await later()
    expect(one.anew).toEqual(['黃'])
  })

  it('keep their order, by which the browser chooses between two that have a letter', async () => {
    const [first, one] = [chapter(), chapter('地')]
    await lend(first)
    for (const letter of '天黃') {
      faces.get(letter)!.begin()
      faces.get(letter)!.arrive()
    }
    await later()
    await lend(one)
    const shown = lent.loadMissed(one.doc)
    faces.get('地')!.arrive()
    await shown
    // (the one in use that comes after it is given again after it; not the one nothing is set in)
    expect(one.anew).toEqual(['地', '黃'])
  })

  it('do not come to a chapter that has gone', async () => {
    const one = chapter('地')
    await lend(one)
    const missed = lent.loadMissed(one.doc)
    lent.returnFonts(one.doc)
    faces.get('地')!.arrive()
    await missed
    await later()
    expect(one.anew).toEqual([])
  })
})
