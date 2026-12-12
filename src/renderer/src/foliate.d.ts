// foliate-js ships plain JavaScript modules without type declarations. These cover the part
// of mobi.js that lib/mobi.ts uses.
declare module 'foliate-js/mobi.js' {
  export interface MobiTocItem {
    label: string
    href: string
    subitems?: MobiTocItem[]
  }

  /** A part of the book: loaded, it is a blob: URL of its (X)HTML. Skipped parts have no load. */
  export interface MobiSection {
    id?: number
    linear?: string
    size?: number
    /** KF8: the side a fixed-layout page is set on */
    pageSpread?: 'left' | 'right' | 'center'
    load?: () => Promise<string>
  }

  export interface MobiTarget {
    index: number
    anchor: (doc: Document) => Element | null
  }

  export interface MobiBook {
    sections: MobiSection[]
    toc?: MobiTocItem[]
    /** KF8: the page progression, "rtl" for a book read right to left */
    dir?: string
    rendition?: { layout?: string; viewport?: { width?: string; height?: string } }
    /** filepos:… (MOBI) or kindle:pos:… (KF8) to the part and the element it points at */
    resolveHref(href: string): MobiTarget | undefined | Promise<MobiTarget | undefined>
    /** a picture, style sheet or font (by record index in MOBI, by kindle: URL in KF8) as a blob: URL */
    loadResource(key: number | string): Promise<string>
    destroy(): void
  }

  export class MOBI {
    constructor(options: { unzlib: (data: Uint8Array) => Uint8Array | Promise<Uint8Array> })
    open(file: Blob): Promise<MobiBook>
  }
}
