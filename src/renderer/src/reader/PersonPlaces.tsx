import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../lib/app-store'
import type { PeopleIndex, Place, Quote } from './people/types'
import { chapterOf, Passage } from './PersonPassage'

/** How many places are asked for at a time: a card's height of them, and as many again below. */
const AT_A_TIME = 24
/** How far above the end of those that are there the next are asked for, in px. */
const AHEAD = 500
/** The letters of a passage in the list: two lines. */
const MOST = 42

const KEYS: Record<string, (at: number, last: number) => number> = {
  ArrowDown: (at) => at + 1,
  ArrowUp: (at) => at - 1,
  PageDown: (at) => at + 5,
  PageUp: (at) => at - 5,
  Home: () => 0,
  End: (_at, last) => last
}

/** Those in the same chapter, one after another, under what it is called. */
function byChapter(places: Quote[]): { title: string; places: Quote[]; from: number }[] {
  const chapters: { title: string; places: Quote[]; from: number }[] = []
  for (const [i, quote] of places.entries()) {
    const title = chapterOf(quote.place) ?? ''
    const last = chapters[chapters.length - 1]
    if (last?.title === title) last.places.push(quote)
    else chapters.push({ title, places: [quote], from: i })
  }
  return chapters
}

/**
 * Every place somebody is named at before the one asked about, the latest first, under the chapters
 * they are in: more of them as the list is scrolled. The arrows go from one to the next, and Enter
 * goes there.
 */
export function PersonPlaces({ people, name, until }: { people: PeopleIndex; name: string; until: Place }): React.JSX.Element {
  const t = useT()
  const [places, setPlaces] = useState<Quote[]>([])
  const [here, setHere] = useState(0)
  const chapters = useMemo(() => byChapter(places), [places])
  const list = useRef<HTMLDivElement>(null)
  /** how many have been asked for; Infinity once there are no more */
  const asked = useRef(0)

  const more = useCallback((): void => {
    const skip = asked.current
    if (skip === Infinity) return
    asked.current = skip + AT_A_TIME
    people.places(name, until, skip, AT_A_TIME).then(
      (next) => {
        if (next.length < AT_A_TIME) asked.current = Infinity
        setPlaces((were) => (were.length === skip ? [...were, ...next] : were))
      },
      (err: unknown) => {
        console.error('The places of a name could not be told', err)
        asked.current = Infinity
      }
    )
  }, [people, name, until])

  // (again until they fill the list, and go on below it)
  const look = useCallback((): void => {
    const el = list.current
    if (el && asked.current === places.length && el.scrollHeight - el.scrollTop - el.clientHeight < AHEAD) more()
  }, [more, places.length])
  useEffect(look, [look])

  // (the keys, which came to the list before there was anything in it, go to the first)
  const some = places.length > 0
  useLayoutEffect(() => {
    if (some && document.activeElement === list.current) list.current?.querySelector<HTMLElement>('.person-line')?.focus({ preventScroll: true })
  }, [some])

  const keys = (e: React.KeyboardEvent): void => {
    const go = Object.hasOwn(KEYS, e.key) && !e.ctrlKey && !e.altKey && KEYS[e.key]
    const lines = [...(list.current?.querySelectorAll<HTMLElement>('.person-line') ?? [])]
    const now = lines.indexOf(e.target as HTMLElement)
    if (!go || !lines.length) return
    e.preventDefault()
    lines[Math.max(0, Math.min(go(now, lines.length - 1), lines.length - 1))].focus()
  }

  return (
    <div
      ref={list}
      className="person-body person-places"
      tabIndex={-1}
      role="group"
      aria-label={name}
      onScroll={look}
      onKeyDown={keys}
      onFocus={(e) => {
        const at = (e.target as HTMLElement).closest<HTMLElement>('[data-at]')?.dataset.at
        if (at) setHere(Number(at))
      }}
    >
      <p className="person-order">{t('personPlacesOrder')}</p>
      {chapters.map(({ title, places, from }) => (
        <section key={from}>
          {title && <h3>{title}</h3>}
          <ul>
            {places.map((quote, i) => (
              <li key={from + i} data-at={from + i}>
                <Passage quote={quote} most={MOST} tabIndex={from + i === here ? 0 : -1} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
