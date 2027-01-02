import { readFileSync } from 'fs'
import { join } from 'path'
import JSZip from 'jszip'
import { parseTxt } from '../src/renderer/src/lib/txt'
import type { Place, SectionText } from '../src/renderer/src/reader/people/types'

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
const SPACE = /[\s\u3000]/g

/** A text as a book of its own, its chapters headed 第…章. */
export function book(text: string): SectionText[] {
  return text.split(/\n(?=第.{1,3}[章回部])/).map((part) => {
    const lines = part.split('\n').map((line) => line.replace(SPACE, ''))
    return { text: lines.join('\n'), kind: 'story', headings: /^第.{1,3}[章回部]/.test(lines[0]) ? [[0, lines[0].length]] : [] }
  })
}

/** 紅樓夢, a file for each of its chapters. */
export function hongloumeng(): SectionText[] {
  return parseTxt(new Uint8Array(readFileSync(join(FIXTURES, 'hongloumeng.txt'))), '紅樓夢', String).chapters.map(({ title, paragraphs, role }) => {
    const heading = title.replace(SPACE, '')
    return { text: [heading, ...paragraphs.map((p) => p.replace(SPACE, ''))].join('\n'), kind: role ? 'other' : 'story', headings: [[0, heading.length]] }
  })
}

/** 西遊記, in the files Project Gutenberg cut it into. */
export async function xiyouji(): Promise<SectionText[]> {
  const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'xiyouji.epub')))
  const names = Object.keys(zip.files).filter((name) => /\.x?html$/.test(name) && !/toc|nav|wrap/.test(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const pages = await Promise.all(names.map((name) => zip.file(name)!.async('string')))
  return pages.map((page) => {
    const paragraphs = [...page.replace(/<head>[\s\S]*?<\/head>/, '').matchAll(/<(p|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2].replace(/<[^>]*>|&[^;]{1,8};/g, '').replace(SPACE, ''))
    const text = paragraphs.filter(Boolean).join('\n')
    return { text, kind: /[\u3400-\u9fff]{20}/.test(text) ? 'story' : 'other', headings: [] }
  })
}

/** The place a share of the way through a book. */
export function placeAt(sections: SectionText[], share: number): Place {
  let at = Math.floor(share * sections.reduce((n, { text }) => n + text.length, 0))
  let chapter = 0
  while (at > sections[chapter].text.length) at -= sections[chapter++].text.length
  return { chapter, at }
}

/** The book as if it ended at a place. */
export function cutAt(sections: SectionText[], { chapter, at }: Place): SectionText[] {
  const { text, kind, headings } = sections[chapter]
  return [...sections.slice(0, chapter), { text: text.slice(0, at), kind, headings: headings.filter(([from]) => from < at).map(([from, to]) => [from, Math.min(to, at)]) }]
}
