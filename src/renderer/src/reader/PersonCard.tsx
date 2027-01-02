import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { languageScript, scriptLang } from '@shared/language'
import { IconChevronLeft } from '../components/Icons'
import { Popover } from '../components/Popover'
import { useAppStore, useT, type Translate } from '../lib/app-store'
import type { AskedPerson } from './engine/types'
import type { Card, Place, Quote } from './people/types'
import { PersonFoot } from './PersonFoot'
import { closePerson, getEngine, isEpub, recordJump, usePageScript, useReader } from './reader-store'
import { placeSlip, usePutAway } from './slip'
import { BOOK_FONT, fontCss } from './themes'

/** The height a card may come to: it opens on the side of its line that has room for it. */
const ROOM = 440
/** How long after a press the card shows, ms: the second press of a double-click comes by then, and puts it away unseen. */
const DOUBLE_MS = 200
/** How many other names of somebody's are told. */
const MOST_NAMES = 4

const chapterOf = (place: Place | undefined): string | undefined => {
  const engine = getEngine()
  return place && isEpub(engine) ? engine.chapterOfPlace(place) : undefined
}

/** 第六回 of 第六回 賈寶玉初試雲雨情; a title without a number in quotation marks, if it is short. */
function shortChapter(label: string | undefined, t: Translate): string | undefined {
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

/** A sentence of the book with the name in it; pressed, it is gone to. */
function Sentence({ quote, label }: { quote: Quote; label?: string }): React.JSX.Element {
  const t = useT()
  const [start, length] = quote.name
  const chapter = chapterOf(quote.place)
  return (
    <button className={`person-line${label ? ' later' : ''}`} title={t('personGo')} onClick={() => goTo(quote)}>
      {label && <span className="person-label">{label}</span>}
      <span className="person-words">
        {quote.text.slice(0, start)}
        <b>{quote.text.slice(start, start + length)}</b>
        {quote.text.slice(start + length)}
      </span>
      {chapter && <span className="person-chapter">{chapter}</span>}
    </button>
  )
}

/** What the book has told of somebody by then, in its own sentences. */
function About({ card, onPick }: { card: Card; onPick(name: string): void }): React.JSX.Element {
  const t = useT()
  const { name, also, times, first, intro, last } = card
  const told = intro ?? first
  const from = shortChapter(chapterOf(first?.place), t)
  return (
    <>
      <header className="person-head">
        <h2>{name}</h2>
        {also.length > 0 && <span className="person-also">{t('personAlso', { names: also.slice(0, MOST_NAMES).join(t('personAnd')) })}</span>}
        <p>
          {times
            ? [from && t('personFirstIn', { chapter: from }), t(times === 1 ? 'personTimesOne' : 'personTimes', { n: times })].filter(Boolean).join(' · ')
            : t('personFirstHere')}
        </p>
      </header>
      {told ? <Sentence quote={told} /> : <p className="person-none">{t('personNone')}</p>}
      {last && <Sentence quote={last} label={t('personLast')} />}
      {card.with.length > 0 && (
        <div className="person-with" role="group" aria-label={t('personWith')}>
          <span>{t('personWith')}</span>
          {card.with.map((other) => (
            <button key={other} onClick={() => onPick(other)}>
              {other}
            </button>
          ))}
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
  const [card, setCard] = useState<Card | null>(null)
  const name = path[path.length - 1]

  useEffect(() => {
    let live = true
    const engine = getEngine()
    const people = isEpub(engine) ? engine.people : null
    if (!people) closePerson()
    people?.card(name, asked.place).then(
      (next) => live && setCard(next),
      (err: unknown) => {
        console.error('The book could not say who it is', err)
        if (live) closePerson()
      }
    )
    return () => {
      live = false
    }
  }, [name, asked])

  // (by the height it would take, not the one it was last made to fit: see DictionarySlip)
  const place = useCallback(
    (el: HTMLElement) => {
      const fitted = el.style.maxHeight
      el.style.maxHeight = ''
      const to = placeSlip(el, asked.anchor, ROOM)
      el.style.maxHeight = fitted
      return to
    },
    [asked]
  )

  // (it is made ready meanwhile: the first one takes a while to have its fonts)
  const delay = useRef<number>(undefined)

  // what had the focus goes with the card of the one before: it stays in the card
  const body = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  useLayoutEffect(() => {
    if (held.current && !body.current?.parentElement?.contains(document.activeElement)) body.current?.focus({ preventScroll: true })
  }, [card])

  // (nothing is drawn for the few milliseconds it takes: an empty card would only flash)
  if (!card) return null
  delay.current ??= asked.pressedAt === undefined ? 0 : Math.max(0, Math.round(asked.pressedAt + DOUBLE_MS - performance.now()))
  const before = path[path.length - 2]
  return (
    <Popover
      anchorRect={asked.anchor.rect}
      onClose={closePerson}
      className="person"
      place={place}
      label={t('personLabel', { name: card.name })}
      takeFocus={!!asked.byKeyboard}
      initialFocus=".person-body"
      style={{ animationDelay: `${delay.current}ms` }}
    >
      <div
        className="person-slip"
        style={{ fontFamily: fontCss(BOOK_FONT, script), '--words-font': words } as React.CSSProperties}
        onFocus={() => (held.current = true)}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) held.current = false
        }}
      >
        {before && (
          <button className="person-back" lang={scriptLang(script)} aria-label={t('personBack', { name: before })} onClick={() => setPath((was) => was.slice(0, -1))}>
            <IconChevronLeft />
            {before}
          </button>
        )}
        {/* (somebody else's starts at its top) */}
        <div ref={body} key={card.name} className="person-body" tabIndex={0} role="group" aria-label={card.name} lang={scriptLang(script)}>
          <About card={card} onPick={(other) => setPath((was) => [...was, other])} />
        </div>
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
