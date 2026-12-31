/** How wide a text is set, in Chinese characters: Latin letters and figures take about half of one. */
export const widthOf = (text: string): number => Array.from(text).reduce((sum, c) => sum + (/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c) ? 1 : 0.55), 0)

/** Where a title ends and its subtitle, or a note to it in brackets, begins. */
const SUBTITLE = /\s*(?:[：:｜|]|\s[-–]\s|[—─]{1,2}|[（(])/

/**
 * A title that has room for `most` characters: without its subtitle when it is longer, as a
 * spine has it (被討厭的勇氣, of 被討厭的勇氣：自我啟發之父「阿德勒」的教導), and cut only when that
 * is too long as well.
 */
export function shortTitle(title: string, most: number): string {
  if (widthOf(title) <= most) return title
  const at = title.search(SUBTITLE)
  const main = at > 1 ? title.slice(0, at) : title
  if (widthOf(main) <= most) return main
  let cut = ''
  for (const c of main) {
    if (widthOf(cut + c) > most - 1) break
    cut += c
  }
  return `${cut.trimEnd()}…`
}

/** A Chinese author without the name in Latin letters after it: 馬奎斯, of 馬奎斯（Gabriel García Márquez）. */
export function chineseName(author: string): string {
  return author.replace(/(?<=\p{Script=Han}.*?)\s*[（(][^（()）]*\p{Script=Latin}[^（()）]*[）)]/gu, '')
}
