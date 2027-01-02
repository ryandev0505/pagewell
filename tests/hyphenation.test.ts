import { describe, expect, it } from 'vitest'
import { hyphenationLanguage, loadHyphenator, rawOffset, SHY, stripSoftHyphens, tameHyphens, visibleOffset } from '../src/renderer/src/reader/engine/hyphenation'
import { workSince } from './work'

/** The opening of a chapter in English (Alice's Adventures in Wonderland), French (Les Misérables) and German (Die Verwandlung). */
const ENGLISH =
  'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”'
const FRENCH =
  'En 1815, M. Charles-François-Bienvenu Myriel était évêque de Digne. C’était un vieillard d’environ soixante-quinze ans; il occupait le siège de Digne depuis 1806. Quoique ce détail ne touche en aucune manière au fond même de ce que nous avons à raconter, il n’est peut-être pas inutile, ne fût-ce que pour être exact en tout, d’indiquer ici les bruits et les propos qui avaient couru sur son compte au moment où il était arrivé dans le diocèse.'
const GERMAN =
  'Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett zu einem ungeheueren Ungeziefer verwandelt. Er lag auf seinem panzerartig harten Rücken und sah, wenn er den Kopf ein wenig hob, seinen gewölbten, braunen, von bogenförmigen Versteifungen geteilten Bauch, auf dessen Höhe sich die Bettdecke, zum gänzlichen Niedergleiten bereit, kaum noch erhalten konnte.'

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
    const start = process.cpuUsage()
    // a broken or hostile book: one "word" of 100,000 characters, soft hyphens all through it...
    const shy = `ab${SHY}`.repeat(33_334)
    expect(tameHyphens(shy)).toBe('ab'.repeat(33_334))
    expect(hyphenate(shy)).toBe('ab'.repeat(33_334))
    // ...or of 100,000 letters, which the patterns take seconds over
    const letters = 'abcdefghij'.repeat(10_000)
    expect(hyphenate(letters)).toBe(letters)
    expect(workSince(start)).toBeLessThan(1000)
    // the words around one are broken as before
    expect(hyphenate(`seriously ${letters} innumerable`).split(SHY).join('-')).toBe(`se-ri-ously ${letters} in-nu-mer-able`)
  })

  it('does not hyphenate Chinese', async () => {
    expect(await loadHyphenator('zh-Hant')).toBeNull()
  })

  it('hyphenates a book by its language however its package names it', async () => {
    for (const tag of ['en', 'en-GB', 'EN_us', 'eng', ' en ']) expect(hyphenationLanguage(tag), tag).toBe('en')
    expect(hyphenationLanguage('ger')).toBe('de')
    expect(hyphenationLanguage('fre')).toBe('fr')
    expect(hyphenationLanguage('zho')).toBe('zho')
    // ...and knows when it names none
    for (const tag of ['und', 'mul', '', undefined]) expect(hyphenationLanguage(tag), String(tag)).toBe('')
    const hyphenate = (await loadHyphenator('eng'))!
    expect(hyphenate('innumerable').split(SHY).join('-')).toBe('in-nu-mer-able')
    expect(hyphenate.takes(FRENCH)).toBe(true)
  })

  it('hyphenates a book that names no language only where its text reads as English', async () => {
    for (const tag of [undefined, '', 'und']) {
      const hyphenate = (await loadHyphenator(tag))!
      expect(hyphenate.takes(ENGLISH), `English, ${tag}`).toBe(true)
      expect(hyphenate('innumerable').split(SHY).join('-')).toBe('in-nu-mer-able')
      // English patterns would break French and German where they do not break
      expect(hyphenate.takes(FRENCH), `French, ${tag}`).toBe(false)
      expect(hyphenate.takes(GERMAN), `German, ${tag}`).toBe(false)
      // a chapter of a few words, or of Chinese, does not tell
      expect(hyphenate.takes('CHAPTER I. Down the Rabbit-Hole')).toBe(false)
      expect(hyphenate.takes('混沌未分天地亂，茫茫渺渺無人見。自從盤古破鴻濛，開闢從茲清濁辨。')).toBe(false)
    }
    // a book that names its language is hyphenated in it, whatever a chapter looks like
    expect((await loadHyphenator('fr'))!.takes(FRENCH)).toBe(true)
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
