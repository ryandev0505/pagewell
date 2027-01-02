// What somebody's card and the list of the places they are named at have in common: a passage of
// the book with the name in it, which is gone to when it is pressed.
import { memo } from 'react'
import { type Translate, useT } from '../lib/app-store'
import { shorter } from './people/shorter'
import type { Place, Quote } from './people/types'
import { closePerson, getEngine, isEpub, recordJump } from './reader-store'

/** What the contents call the chapter a place is in. */
export const chapterOf = (place: Place | undefined): string | undefined => {
  const engine = getEngine()
  return place && isEpub(engine) ? engine.chapterOfPlace(place) : undefined
}

/** 第六回 of 第六回 賈寶玉初試雲雨情; a title without a number in quotation marks, if it is short. */
export function shortChapter(label: string | undefined, t: Translate): string | undefined {
  if (!label) return undefined
  const number = /^\s*(第\s*[^\s第]{1,8}?\s*[回章節节卷集部篇幕話话])/.exec(label)?.[1]
  return number ?? (label.length <= 12 ? t('personInTitle', { title: label }) : undefined)
}

function goTo(quote: Quote): void {
  const engine = getEngine()
  recordJump()
  closePerson()
  if (isEpub(engine)) void engine.goToName(quote.place, quote.name[1]).catch((err: unknown) => console.warn('Could not go to a name', err))
}

interface PassageProps {
  quote: Quote
  /** about how many letters of it are shown */
  most: number
  className?: string
  /** what is said before it */
  label?: string
  /** the chapter it is in is told at its end */
  chapter?: boolean
  tabIndex?: number
}

/** A passage of the book, with the name that it is told for marked in it. */
export const Passage = memo(function Passage({ quote, most, className = '', label, chapter, tabIndex }: PassageProps): React.JSX.Element {
  const t = useT()
  const { text, name } = shorter(quote, most)
  const [start, length] = name
  const title = chapterOf(quote.place)
  const short = chapter ? shortChapter(title, t) : undefined
  return (
    <button className={`person-line ${className}`} title={[t('personGo'), title].filter(Boolean).join('\n')} tabIndex={tabIndex} onClick={() => goTo(quote)}>
      {label && <span className="person-label">{label}</span>}
      <span className="person-words">
        {text.slice(0, start)}
        <b>{text.slice(start, start + length)}</b>
        {text.slice(start + length)}
      </span>
      {short && <span className="person-chapter">{short}</span>}
    </button>
  )
})
