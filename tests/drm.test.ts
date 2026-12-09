import { describe, expect, it } from 'vitest'
import { isLockedEpub } from '../src/renderer/src/reader/engine/drm'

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

  it('is not a book whose fonts alone are scrambled (IDPF and Adobe font obfuscation), nor one with no encryption', () => {
    expect(isLockedEpub(['META-INF/encryption.xml'], encryption('http://www.idpf.org/2008/embedding'))).toBe(false)
    expect(isLockedEpub(['META-INF/encryption.xml'], encryption('http://ns.adobe.com/pdf/enc#RC', 'http://www.idpf.org/2008/embedding'))).toBe(false)
    expect(isLockedEpub(['META-INF/container.xml', 'OEBPS/content.opf'], null)).toBe(false)
    expect(isLockedEpub(['META-INF/encryption.xml'], '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"/>')).toBe(false)
  })
})
