// Internal epub.js modules used for runtime patches (see reader/engine/epub-patches.ts and
// lib/epub-files.ts).
/** What epub.js draws highlights with. */
declare module 'marks-pane' {
  interface DrawnMark {
    range?: Range | null
    /** the group of the drawing it is drawn in, and what holds the drawing */
    element?: SVGGElement | null
    container?: Element
    /** the boxes it is drawn over */
    filteredRanges(): DOMRect[]
    render(): void
  }
  export const Highlight: { prototype: DrawnMark }
  export const Underline: { prototype: DrawnMark }
}

declare module 'epubjs/src/archive' {
  const Archive: { prototype: Record<string, unknown> }
  export default Archive
}
declare module 'epubjs/src/book' {
  const Book: { prototype: Record<string, unknown> }
  export default Book
}
declare module 'epubjs/src/resources' {
  const Resources: { prototype: Record<string, unknown> }
  export default Resources
}
declare module 'epubjs/src/utils/path' {
  export default class Path {
    constructor(url: string)
    extension: string
    relative(to: string): string
  }
}
declare module 'epubjs/src/mapping' {
  const Mapping: { prototype: Record<string, unknown> }
  export default Mapping
}
declare module 'epubjs/src/managers/continuous' {
  const ContinuousViewManager: { prototype: Record<string, unknown> }
  export default ContinuousViewManager
}
declare module 'epubjs/src/managers/default' {
  const DefaultViewManager: { prototype: Record<string, unknown> }
  export default DefaultViewManager
}
declare module 'epubjs/src/managers/helpers/views' {
  const Views: { prototype: Record<string, unknown> }
  export default Views
}
declare module 'epubjs/src/managers/views/iframe' {
  const IframeView: { prototype: Record<string, unknown> }
  export default IframeView
}
declare module 'epubjs/src/contents' {
  const Contents: { prototype: Record<string, unknown> }
  export default Contents
}
declare module 'epubjs/src/epubcfi' {
  const EpubCFI: { prototype: Record<string, unknown> }
  export default EpubCFI
}
declare module 'epubjs/src/locations' {
  const Locations: { prototype: Record<string, unknown> }
  export default Locations
}
// hyphenation patterns (hyphen package, ISC)
declare module 'hyphen/*' {
  export function hyphenateSync(text: string, options?: { hyphenChar?: string; minWordLength?: number }): string
}
