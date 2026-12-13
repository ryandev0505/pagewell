import { describe, expect, it } from 'vitest'
import { hyphenationLanguage, loadHyphenator, rawOffset, SHY, stripSoftHyphens, tameHyphens, visibleOffset } from '../src/renderer/src/reader/engine/hyphenation'

describe('auto-hyphenation', () => {
  it('hyphenates English with the TeX patterns', async () => {
    const hyphenate = (await loadHyphenator('en'))!
    const out = hyphenate('I feared I had seriously compromised my own safety on the innumerable mountains')
    // (no break leaves fewer than three letters after it: se-ri-ously, safety)
    expect(out.split(SHY).join('-')).toBe('I feared I had se-ri-ously com-pro-mised my own safety on the in-nu-mer-able moun-tains')
    expect(stripSoftHyphens(out)).toBe('I feared I had seriously compromised my own safety on the innumerable mountains')
  })

  it('breaks words only where a careful compositor would', () => {
    // ~ stands for a soft hyphen the patterns put in
    const shy = (s: string): string => s.replaceAll('~', SHY)
    const shown = (s: string, english = true): string => tameHyphens(shy(s), english).split(SHY).join('~')
    // two letters before a break, three after
    expect(shown('peri~od sud~den~ly in~nu~mer~able')).toBe('period sud~denly in~nu~mer~able')
    // no names, no compounds, no addresses
    expect(shown('said Eliz~abeth Ben~net')).toBe('said Elizabeth Bennet')
    expect(shown('draw~ing-room')).toBe('drawing-room')
    expect(shown('www.guten~berg.org')).toBe('www.gutenberg.org')
    // the text is otherwise as it was
    expect(stripSoftHyphens(tameHyphens(shy('a com~pro~mised, well-known Eliz~abeth.'), true))).toBe('a compromised, well-known Elizabeth.')
  })

  it('breaks a capitalised word that starts a sentence, and German nouns', () => {
    const shy = (s: string): string => s.replaceAll('~', SHY)
    const shown = (s: string, english: boolean): string => tameHyphens(shy(s), english).split(SHY).join('~')
    // a capital that starts a sentence names no one; after a title's full stop, one does
    expect(shown('It rained. Not~with~stand~ing the rain, “Cer~tainly,” she said.', true)).toBe('It rained. Not~with~stand~ing the rain, “Cer~tainly,” she said.')
    expect(shown('Not~with~stand~ing the rain', true)).toBe('Not~with~stand~ing the rain')
    expect(shown('He met Mr. Ben~net and J. Eliz~abeth Smith.', true)).toBe('He met Mr. Bennet and J. Elizabeth Smith.')
    // a word in capitals breaks in no language, though it starts a quotation
    expect(shown('labelled “OR~ANGE MAR~MA~LADE”', true)).toBe('labelled “ORANGE MARMALADE”')
    expect(shown('die GE~SELL~SCHAFT', false)).toBe('die GESELLSCHAFT')
    // every German noun has a capital
    expect(shown('die Donau~dampf~schiff~fahrt und das Ge~sell~schafts~spiel', false)).toBe('die Donau~dampf~schiff~fahrt und das Ge~sell~schafts~spiel')
  })

  it('breaks German nouns with the German patterns', async () => {
    const hyphenate = (await loadHyphenator('de'))!
    expect(hyphenate('die Gesellschaft der Wissenschaften').split(SHY).join('-')).toMatch(/Ge-sell-schaft .*Wis-sen-schaf-ten/)
  })

  it('reads a word of any length in time in proportion to it, and breaks none longer than a word is', async () => {
    const hyphenate = (await loadHyphenator('en'))!
    const start = performance.now()
    // a broken or hostile book: one "word" of 100,000 characters, soft hyphens all through it...
    const shy = `ab${SHY}`.repeat(33_334)
    expect(tameHyphens(shy)).toBe('ab'.repeat(33_334))
    expect(hyphenate(shy)).toBe('ab'.repeat(33_334))
    // ...or of 100,000 letters, which the patterns take seconds over
    const letters = 'abcdefghij'.repeat(10_000)
    expect(hyphenate(letters)).toBe(letters)
    expect(performance.now() - start).toBeLessThan(1000)
    // the words around one are broken as before
    expect(hyphenate(`seriously ${letters} innumerable`).split(SHY).join('-')).toBe(`se-ri-ously ${letters} in-nu-mer-able`)
  })

  it('does not hyphenate Chinese', async () => {
    expect(await loadHyphenator('zh-Hant')).toBeNull()
  })

  it('hyphenates a book by its language however its package names it, and one that names none as English', async () => {
    for (const tag of ['en', 'en-GB', 'EN_us', 'eng', ' en ', 'und', '', undefined]) expect(hyphenationLanguage(tag), String(tag)).toBe('en')
    expect(hyphenationLanguage('ger')).toBe('de')
    expect(hyphenationLanguage('fre')).toBe('fr')
    expect(hyphenationLanguage('zho')).toBe('zho')
    const hyphenate = (await loadHyphenator('eng'))!
    expect(hyphenate('innumerable').split(SHY).join('-')).toBe('in-nu-mer-able')
  })

  it('maps CFI offsets across soft hyphens both ways', () => {
    const data = `com${SHY}pro${SHY}mised safety`
    // "mised" starts at visible offset 6, raw offset 8
    expect(visibleOffset(data, 8)).toBe(6)
    expect(rawOffset(data, 6)).toBe(8)
    for (let v = 0; v <= 'compromised safety'.length; v++) {
      expect(visibleOffset(data, rawOffset(data, v))).toBe(v)
    }
    // text without soft hyphens is unchanged
    expect(rawOffset('plain', 3)).toBe(3)
    expect(visibleOffset('plain', 3)).toBe(3)
  })

  it('maps CFI offsets across the word joiners put before dashes, not across a book’s own', () => {
    const WJ = String.fromCharCode(0x2060)
    // com-pro-mised, then a joiner the reader put in (offset 13), then the dash
    const data = `com${SHY}pro${SHY}mised${WJ}—and`
    const added = [13]
    // the dash is the 12th character of "compromised—and", at offset 14 in the node
    expect(visibleOffset(data, 14, added)).toBe(11)
    expect(rawOffset(data, 11, added)).toBe(14)
    for (let v = 0; v <= 'compromised—and'.length; v++) expect(visibleOffset(data, rawOffset(data, v, added), added)).toBe(v)
    // a joiner the book has is a character of its text, counted as before
    expect(visibleOffset(`a${WJ}—b`, 2)).toBe(2)
    expect(rawOffset(`a${WJ}—b`, 2)).toBe(2)
  })

  it('gives the text of a held dash as the book has it', () => {
    const WJ = String.fromCharCode(0x2060)
    const NBSP = String.fromCharCode(0xa0)
    expect(stripSoftHyphens(`twenty${WJ}—and, twenty${NBSP}– and`)).toBe('twenty—and, twenty – and')
    // a no-break space anywhere else is the book's
    expect(stripSoftHyphens(`Mr.${NBSP}Darcy`)).toBe(`Mr.${NBSP}Darcy`)
  })
})
