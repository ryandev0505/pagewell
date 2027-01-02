import { describe, expect, it } from 'vitest'
import { MAX_ENCRYPTION_XML } from '../src/main/locked'
import { isLockedEpub } from '../src/shared/drm'
import { workSince } from './work'

const encryption = (...algorithms: string[]): string =>
  `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#" xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
${algorithms
  .map(
    (a, i) => `<enc:EncryptedData>
  <enc:EncryptionMethod Algorithm="${a}"/>
  <ds:KeyInfo><ds:RetrievalMethod URI="license.lcpl#/encryption/content_key" Type="http://readium.org/2014/01/lcp#EncryptedContentKey"/></ds:KeyInfo>
  <enc:CipherData><enc:CipherReference URI="OEBPS/item${i}"/></enc:CipherData>
</enc:EncryptedData>`
  )
  .join('\n')}
</encryption>`

describe('an EPUB locked by DRM', () => {
  it('is known by text encrypted in META-INF/encryption.xml (Adobe, Kobo, Readium LCP)', () => {
    expect(isLockedEpub(['META-INF/encryption.xml', 'META-INF/rights.xml'], encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc'))).toBe(true)
    expect(isLockedEpub(['META-INF/encryption.xml'], encryption('http://www.w3.org/2001/04/xmlenc#aes256-cbc'))).toBe(true)
    // a font scrambled against copying, and a chapter encrypted
    expect(
      isLockedEpub(['META-INF/encryption.xml'], encryption('http://www.idpf.org/2008/embedding', 'http://www.w3.org/2001/04/xmlenc#aes128-cbc'))
    ).toBe(true)
  })

  it("is known by Apple's and Readium's files, whatever encryption.xml says", () => {
    expect(isLockedEpub(['META-INF/container.xml', 'META-INF/sinf.xml'], null)).toBe(true)
    expect(isLockedEpub(['META-INF/container.xml', 'META-INF/license.lcpl'], null)).toBe(true)
  })

  it('is known however the tag is written: quotes, prefix, other attributes first, line breaks, spaces', () => {
    const [aes, font] = ['http://www.w3.org/2001/04/xmlenc#aes128-cbc', 'http://www.idpf.org/2008/embedding']
    for (const tag of [
      (a: string) => `<EncryptionMethod Algorithm="${a}"/>`,
      (a: string) => `<EncryptionMethod Algorithm='${a}'></EncryptionMethod>`,
      (a: string) => `<x-enc:EncryptionMethod Id="m1" note='a = b' Algorithm="${a}">`,
      (a: string) => `<enc:EncryptionMethod\r\n\t  Id="m1"\r\n\t  Algorithm\n =\n "${a}"\n/>`,
      (a: string) => `<EncryptionMethod Algorithm=" ${a} "/>`
    ]) {
      expect(isLockedEpub([], `<encryption>${tag(aes)}</encryption>`), tag(aes)).toBe(true)
      expect(isLockedEpub([], `<encryption>${tag(font)}</encryption>`), tag(font)).toBe(false)
      expect(isLockedEpub([], `<encryption>${tag(font)}${tag(aes)}</encryption>`), tag(aes)).toBe(true)
    }
    for (const none of ['<EncryptionMethod/>', '<EncryptionMethods Algorithm="x"/>', '<EncryptionMethod/><Other Algorithm="x"/>', '<EncryptionMethod MyAlgorithm="x"/>']) {
      expect(isLockedEpub([], none), none).toBe(false)
    }
  })

  // the file is anyone's to write, and the library looks at it as the book is added: a pattern
  // that goes over the same text again and again kept the whole app waiting, for minutes
  const shapes: Record<string, [string, string]> = {
    'tags that never end': ['', '<EncryptionMethod '],
    'tags with a prefix that never end': ['', '<enc:EncryptionMethod x="" '],
    'names without a value': ['<EncryptionMethod ', 'Algorithm '],
    'values that never begin': ['<EncryptionMethod ', 'Algorithm= '],
    'spaces before the =': ['<EncryptionMethod Algorithm', ' '],
    'spaces after the =': ['<EncryptionMethod Algorithm=', ' \n'],
    'a value that never ends': ['<EncryptionMethod Algorithm="', 'a'],
    'a prefix that never ends': ['<', 'a-'],
    'prefixes that never end': ['', '<a-b'],
    'fonts alone, thousands of them': ['', '<EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>']
  }
  for (const [name, [start, unit]] of Object.entries(shapes)) {
    it(`is looked for in no time in ${name}`, () => {
      const text = start + unit.repeat(Math.floor((MAX_ENCRYPTION_XML - start.length) / unit.length))
      const from = process.cpuUsage()
      expect(isLockedEpub([], text)).toBe(false)
      expect(workSince(from)).toBeLessThan(1000)
    })
  }

  it('is not a book whose fonts alone are scrambled (IDPF and Adobe font obfuscation), nor one with no encryption', () => {
    expect(isLockedEpub(['META-INF/encryption.xml'], encryption('http://www.idpf.org/2008/embedding'))).toBe(false)
    expect(isLockedEpub(['META-INF/encryption.xml'], encryption('http://ns.adobe.com/pdf/enc#RC', 'http://www.idpf.org/2008/embedding'))).toBe(false)
    expect(isLockedEpub(['META-INF/container.xml', 'OEBPS/content.opf'], null)).toBe(false)
    expect(isLockedEpub(['META-INF/encryption.xml'], '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"/>')).toBe(false)
  })
})
