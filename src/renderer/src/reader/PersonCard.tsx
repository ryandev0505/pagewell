import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { languageScript, scriptLang } from '@shared/language'
import { IconChevronLeft, IconChevronRight } from '../components/Icons'
import { Popover } from '../components/Popover'
import { useAppStore, useT } from '../lib/app-store'
import type { AskedPerson } from './engine/types'
import type { Card, PeopleIndex, Place } from './people/types'
import { PersonFoot } from './PersonFoot'
import { chapterOf, Passage, shortChapter } from './PersonPassage'
import { PersonPlaces } from './PersonPlaces'
import { closePerson, getEngine, isEpub, usePageScript, useReader } from './reader-store'
import { placeSlip, usePutAway } from './slip'
import { BOOK_FONT, fontCss } from './themes'

/** The height a card may come to: it opens on the side of its line that has room for it. */
const ROOM = 500
/** How long after a press the card shows, ms: the second press of a double-click comes by then, and puts it away unseen. */
const DOUBLE_MS = 200
/** How many other names of somebody's are told. */
const MOST_NAMES = 4
/** About how many letters of a passage are shown: four lines of the first, and three of the others, a size smaller. */
const MOST_FIRST = 76
const MOST_OTHER = 62

/** What is told of somebody, and whether they are named at other places than it has. */
interface About {
  card: Card
  more: boolean
}

async function ask(people: PeopleIndex, name: string, until: Place): Promise<About> {
  const card = await people.card(name, until)
  const shown = card.told.length + (card.last ? 1 : 0)
  return { card, more: card.times > shown && (await people.places(name, until, shown, 1)).length > 0 }
}

/** What the book has told of somebody by then, in its own words: who they are, where they were last, and whom they are seen with. */
function Telling({ about: { card, more }, onAll, onPick }: { about: About; onAll(): void; onPick(name: string): void }): React.JSX.Element {
  const t = useT()
  const { name, also, times, first, told, last } = card
  const from = shortChapter(chapterOf(first), t)
  return (
    <>
      <header className="person-head">
        <h2>{name}</h2>
        {also.length > 0 && <span className="person-also">{t('personAlso', { names: also.slice(0, MOST_NAMES).join(t('personAnd')) })}</span>}
        <p>
          {times > 0 && from && <span>{t('personFirstIn', { chapter: from })}</span>}
          <span>{times ? t(times === 1 ? 'personTimesOne' : 'personTimes', { n: times }) : t('personFirstHere')}</span>
          {/* (up here, where a card that scrolls has it in view) */}
          {more && (
            <button className="person-places-all" aria-label={t('personPlacesLabel')} onClick={onAll}>
              {t('personPlaces')}
              <IconChevronRight />
            </button>
          )}
        </p>
      </header>
      {!told.length && <p className="person-none">{t('personNone')}</p>}
      {told.map((quote, i) => (
        <Passage key={i} quote={quote} most={i ? MOST_OTHER : MOST_FIRST} className={i ? undefined : 'main'} chapter />
      ))}
      {last && <Passage quote={last} most={MOST_OTHER} label={t('personLast')} chapter />}
      {card.with.length > 0 && (
        <div className="person-with" role="group" aria-label={t('personWith')}>
          <span>{t('personWith')}</span>
          <div>
            {card.with.map((other) => (
              <button key={other} onClick={() => onPick(other)}>
                {other}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

function Slip({ asked }: { asked: AskedPerson }): React.JSX.Element | null {
  const t = useT()
  const script = usePageScript()
  // (its own words are in the characters of the interface, which a font for the book's may not have)
  const words = useAppStore((s) => fontCss(BOOK_FONT, languageScript(s.settings.language)))
  /** whose cards have been gone through, the one shown last */
  const [path, setPath] = useState([asked.name])
  const [about, setAbout] = useState<About | null>(null)
  /** the card has turned to the list of the places they are named at */
  const [all, setAll] = useState(false)
  const name = path[path.length - 1]
  const engine = getEngine()
  const people = isEpub(engine) ? engine.people : null

  useEffect(() => {
    let live = true
    if (!people) closePerson()
    else {
      ask(people, name, asked.place).then(
        (next) => live && setAbout(next),
        (err: unknown) => {
          console.error('The book could not say who it is', err)
          if (live) closePerson()
        }
      )
    }
    return () => {
      live = false
    }
  }, [people, name, asked])

  // (the list is lower than a long card: it stays on the side that one opened on)
  const room = useRef(ROOM)
  // (by the height it would take, not the one it was last made to fit: see DictionarySlip)
  const place = useCallback(
    (el: HTMLElement) => {
      const fitted = el.style.maxHeight
      el.style.maxHeight = ''
      room.current = Math.max(room.current, el.offsetHeight)
      const to = placeSlip(el, asked.anchor, room.current)
      el.style.maxHeight = fitted
      return to
    },
    [asked]
  )

  // (it is made ready meanwhile: the first one takes a while to have its fonts)
  const delay = useRef<number>(undefined)

  // what had the focus goes as the card turns to somebody else, or to the list and back: it stays in the card
  const slip = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const turned = useRef(false)
  useLayoutEffect(() => {
    const el = slip.current
    if (held.current && el && !el.contains(document.activeElement)) {
      const back = turned.current && !all && el.querySelector<HTMLElement>('.person-places-all')
      if (back) back.focus()
      else el.querySelector<HTMLElement>('.person-body')?.focus({ preventScroll: true })
    }
    turned.current = all
  }, [about, all])

  // (nothing is drawn for the few milliseconds it takes: an empty card would only flash)
  if (!about || !people) return null
  const { card } = about
  delay.current ??= asked.pressedAt === undefined ? 0 : Math.max(0, Math.round(asked.pressedAt + DOUBLE_MS - performance.now()))
  const before = all ? card.name : path[path.length - 2]
  const back = (): void => (all ? setAll(false) : setPath((was) => was.slice(0, -1)))
  return (
    <Popover
      anchorRect={asked.anchor.rect}
      onClose={closePerson}
      onEscape={all ? back : closePerson}
      className="person"
      place={place}
      label={t('personLabel', { name: card.name })}
      takeFocus={!!asked.byKeyboard}
      initialFocus=".person-body"
      style={{ animationDelay: `${delay.current}ms` }}
    >
      <div
        ref={slip}
        className="person-slip"
        style={{ fontFamily: fontCss(BOOK_FONT, script), '--words-font': words } as React.CSSProperties}
        onFocus={() => (held.current = true)}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) held.current = false
        }}
      >
        {before && (
          <button className="person-back" lang={scriptLang(script)} aria-label={t('personBack', { name: before })} onClick={back}>
            <IconChevronLeft />
            {before}
          </button>
        )}
        {all ? (
          <PersonPlaces people={people} name={card.name} until={asked.place} />
        ) : (
          // (somebody else's starts at its top)
          <div key={card.name} className="person-body" tabIndex={0} role="group" aria-label={card.name} lang={scriptLang(script)}>
            <Telling about={about} onAll={() => setAll(true)} onPick={(other) => setPath((was) => [...was, other])} />
          </div>
        )}
        <PersonFoot card={card} asked={asked} />
      </div>
    </Popover>
  )
}

/**
 * Who somebody in a novel is, beside their name: the sentence of the book that says it, the last
 * one they were in, and whom they are seen with; all from what comes before that place.
 */
export function PersonCard(): React.JSX.Element | null {
  const person = useReader((s) => s.person)
  // (one opened from the list of people stands by its row: it goes with that, and not as the page moves beside the pane)
  usePutAway(!!person && !person.fromList, closePerson)
  return person && <Slip key={`${person.place.chapter}.${person.place.at}.${person.name}`} asked={person} />
}
