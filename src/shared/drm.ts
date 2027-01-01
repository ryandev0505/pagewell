/**
 * What the reader is told when a book cannot be opened because it is locked by DRM (the
 * engine's error message, which the reader looks for).
 */
export const LOCKED_BOOK = 'locked-book'

/** Font obfuscation (IDPF's, Adobe's): a font scrambled against copying, the text readable. */
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'])

/** Files that come with a book locked by Apple's FairPlay, or by Readium LCP. */
export const LOCK_FILES = new Set(['META-INF/sinf.xml', 'META-INF/license.lcpl'])
/** The file that says what of an EPUB is encrypted. */
export const ENCRYPTION_XML = 'META-INF/encryption.xml'

/**
 * An EncryptionMethod tag, and the algorithm it names. A tag is matched up to the next "<" and no
 * further, and the algorithm looked for in that alone: the file can be made to say anything, and a
 * pattern that looks on from every tag to the end of it takes minutes for a few megabytes.
 */
const METHOD_TAG = /<(?:[\w-]+:)?EncryptionMethod\b[^<>]*/g
const ALGORITHM = /\bAlgorithm\s*=\s*["']([^"']*)["']/

/**
 * Whether an EPUB is locked by DRM, from the names of its files and its
 * META-INF/encryption.xml (null when it has none). A book bought from a store is often
 * sold so (Adobe's DRM, Kobo's, Readium LCP, Apple's): its text is encrypted, and only the
 * store's own app or reader has the key. encryption.xml also lists fonts that are merely
 * scrambled against copying; such a book is not locked.
 */
export function isLockedEpub(names: string[], encryptionXml: string | null): boolean {
  if (names.some((name) => LOCK_FILES.has(name))) return true
  if (!encryptionXml) return false
  for (const [tag] of encryptionXml.matchAll(METHOD_TAG)) {
    const algorithm = ALGORITHM.exec(tag)?.[1]
    if (algorithm !== undefined && !FONT_OBFUSCATION.has(algorithm.trim())) return true
  }
  return false
}
