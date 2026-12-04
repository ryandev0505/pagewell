import { describe, expect, it } from 'vitest'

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

  it('gives up on fonts that never arrive', async () => {
    const { fontsSettled } = await import('../src/renderer/src/reader/engine/epub-patches')
    const started = Date.now()
    await fontsSettled({ status: 'loading', ready: new Promise(() => undefined) }, (done) => setTimeout(done, 0), undefined, 30)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

/** CSSRule.IMPORT_RULE and CSSRule.FONT_FACE_RULE */
const IMPORT = 3
const FONT_FACE = 5

interface FakeSheet {
  cssRules: { type: number; styleSheet?: FakeSheet | null }[]
}

/** A chapter whose style @imports the bundled @font-face rules, not yet arrived. */
function chapter(): { doc: { styleSheets: FakeSheet[] }; fonts: FakeSheet; arrive: () => void } {
  const fonts: FakeSheet = { cssRules: [{ type: FONT_FACE }, { type: FONT_FACE }] }
  const imported: { type: number; styleSheet: FakeSheet | null } = { type: IMPORT, styleSheet: null }
  const style: FakeSheet = { cssRules: [imported, { type: 1 }] }
  return { doc: { styleSheets: [{ cssRules: [{ type: 1 }] }, style] }, fonts, arrive: () => (imported.styleSheet = fonts) }
}

describe('importsArrived', () => {
  it("is false until the stylesheet a chapter's style imports is in", async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { doc, arrive } = chapter()
    expect(importsArrived(doc)).toBe(false)
    arrive()
    expect(importsArrived(doc)).toBe(true)
  })

  it('looks into the imported sheets for imports of their own', async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { doc, fonts, arrive } = chapter()
    arrive()
    fonts.cssRules.unshift({ type: IMPORT, styleSheet: null })
    expect(importsArrived(doc)).toBe(false)
  })

  it("passes over a sheet whose rules it may not read (another origin's)", async () => {
    const { importsArrived } = await import('../src/renderer/src/reader/engine/epub-patches')
    const unreadable = {
      get cssRules(): never {
        throw new DOMException('cannot access rules', 'SecurityError')
      }
    }
    expect(importsArrived({ styleSheets: [unreadable] })).toBe(true)
  })
})

describe('whenImportsArrive', () => {
  it('waits, frame by frame, for the imported stylesheet', async () => {
    const { whenImportsArrive } = await import('../src/renderer/src/reader/engine/epub-patches')
    const { nextFrame, frame } = frames()
    const { doc, arrive } = chapter()
    let done = false
    void whenImportsArrive(doc, nextFrame).then(() => (done = true))
    await frame()
    await frame()
    expect(done).toBe(false)

    arrive()
    await frame()
    expect(done).toBe(true)
  })

  it('gives up on a stylesheet that never arrives', async () => {
    const { whenImportsArrive } = await import('../src/renderer/src/reader/engine/epub-patches')
    const started = Date.now()
    await whenImportsArrive(chapter().doc, (done) => setTimeout(done, 5), 30)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
