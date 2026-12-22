import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InstalledFont, InstalledFontList } from '../src/shared/types'

// The window's side of the installed fonts, with a stand-in for the main process and for CSS.

const font = (family: string): InstalledFont => ({ family, names: {}, hant: false, hans: false, han: false, vertical: false, bitmaps: [] })
/** the fonts CSS finds */
let registered: string[]
/** what the main process answers, one time after another; the last answer stays */
let answers: (InstalledFontList | Error)[]
let asked: number

beforeEach(() => {
  vi.resetModules()
  registered = ['Arial', 'Verdana']
  asked = 0
  const context = {
    font: '',
    measureText: () => ({ width: registered.some((f) => context.font.includes(`"${f}"`)) ? 500 : context.font.length, actualBoundingBoxAscent: 0 })
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  const installedFonts = async (): Promise<InstalledFontList> => {
    const answer = answers[Math.min(asked++, answers.length - 1)]
    if (answer instanceof Error) throw answer
    return answer
  }
  vi.stubGlobal('window', { folio: { installedFonts } })
})
const load = () => import('../src/renderer/src/reader/installed-fonts')

describe('looking for installed fonts', () => {
  it('asks once for a list that is whole, and knows what it has not got', async () => {
    answers = [{ fonts: [font('Arial'), font('Not Registered')], whole: true }]
    const { installedFont, lookForFonts, useInstalledFonts } = await load()
    expect(installedFont('Arial')).toBeUndefined()
    await Promise.all([lookForFonts(['Arial', 'Elsewhere']), lookForFonts()])
    expect(installedFont('Arial')).toMatchObject({ family: 'Arial' })
    expect(installedFont('Elsewhere')).toBeNull()
    expect(installedFont('Not Registered')).toBeNull()
    expect(useInstalledFonts.getState().complete).toBe(true)
    await lookForFonts()
    await lookForFonts(['Another'])
    expect(asked).toBe(1)
  })

  it('says of no font that it is missing when the list failed, and asks again', async () => {
    answers = [new Error('no fonts today'), new Error('nor now'), { fonts: [font('Arial')], whole: true }]
    const { installedFont, lookForFonts, useInstalledFonts } = await load()
    await Promise.all([lookForFonts(['Arial', 'Elsewhere']), lookForFonts(['Arial'])])
    expect([installedFont('Arial'), installedFont('Elsewhere')]).toEqual([undefined, undefined])
    expect(asked).toBe(1)
    await lookForFonts()
    expect(useInstalledFonts.getState()).toMatchObject({ complete: false, looked: new Map() })
    await lookForFonts(['Arial', 'Elsewhere'])
    expect(installedFont('Arial')).toMatchObject({ family: 'Arial' })
    expect(installedFont('Elsewhere')).toBeNull()
    expect(asked).toBe(3)
  })

  it('shows what could be read of a list, and asks again for the rest', async () => {
    answers = [{ fonts: [font('Arial')], whole: false }, { fonts: [font('Arial'), font('Verdana')], whole: true }]
    const { installedFont, lookForFonts, useInstalledFonts } = await load()
    await lookForFonts(['Verdana'])
    expect(installedFont('Verdana')).toBeUndefined()
    answers.unshift(answers[0])
    await lookForFonts()
    expect(useInstalledFonts.getState().complete).toBe(true)
    expect([installedFont('Arial')?.family, installedFont('Verdana')]).toEqual(['Arial', undefined])
    await lookForFonts()
    expect(installedFont('Verdana')).toMatchObject({ family: 'Verdana' })
    await lookForFonts()
    expect(asked).toBe(3)
  })
})
