import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { scriptLang } from '@shared/language'
import { wordsNotNames } from '@shared/not-names'
import { focusFirst } from '../components/dialog-focus'
import { IconPerson } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import type { Relocation } from './engine/types'
import { peopleHere } from './people/shown'
import type { Met, Place } from './people/types'
import { closePerson, getEngine, sayNotName, usePageScript, useReader } from './reader-store'
import { BOOK_FONT, fontCss } from './themes'

/** Pages turned one after another are left to themselves; the list follows this much later, in ms. */
const REST = 120

/** How long somebody looked for from their card is brought into view when their row comes, in ms: the pane opens meanwhile, and the page is laid out anew. */
const LOOKED_FOR = 3000

/** How soon the list of the page in view must come for a row pressed just before, in ms. */
const SOON = 1000

/** Between the pane and a card beside it, in px. */
const CARD_GAP = 8

/** Whether the notes pane has the people: of a novel whose names are known, or one with words to take for names again. */
export function useHasPeople(): boolean {
  const on = useAppStore((s) => !!s.settings.reader.whoIsThis)
  return useReader((s) => s.people > 0 || (on && (s.peopleSought || wordsNotNames(s.data.notNames).length > 0)))
}

interface Shown {
  met: Met[]
  until: Place
  /** the pages in view then */
  page: Relocation
  /** how often the names had changed by then */
  changes: number
}

/**
 * Whether pages may come before others: where that can't be told, they may. (How far they are can
 * be the same for two that follow each other, and a guess for one of them.)
 */
const mayBeBefore = (page: Relocation, other: Relocation): boolean =>
  page.location !== other.location && (page.progress <= other.progress || !!page.progressGuessed !== !!other.progressGuessed)

/**
 * Those met up to the end of the page in view. It follows the page, in the time page turns leave.
 * Back from further on, what was known there isn't to be shown until then (`ahead`).
 */
function useMet(): { shown: Shown | null; ahead: boolean } {
  const [shown, setShown] = useState<Shown | null>(null)
  const ahead = useReader((s) => !!shown && !!s.relocation && mayBeBefore(s.relocation, shown.page))
  const people = useReader((s) => s.people)
  const changes = useReader((s) => s.peopleChanges)
  /** the last question asked, and the one that waits for its turn */
  const asked = useRef(0)
  const waiting = useRef<object | null>(null)

  const askIn = useCallback((ms: number): void => {
    const turn = (waiting.current = {})
    const ask = async (): Promise<void> => {
      if (waiting.current !== turn) return
      waiting.current = null
      const question = ++asked.current
      const page = useReader.getState().relocation
      const here = page && peopleHere()
      if (!here) return
      const changes = useReader.getState().peopleChanges
      const met = await here.people.met(here.until)
      if (question === asked.current) startTransition(() => setShown({ met, until: here.until, page, changes }))
    }
    const inTurn = (): void => void ask().catch((err: unknown) => console.warn('people: no answer', err))
    setTimeout(() => waiting.current === turn && requestIdleCallback(inTurn, { timeout: 500 }), ms)
  }, [])

  useEffect(() => {
    // (looked for again in the book's other characters: nobody is shown in those it had)
    asked.current++
    if (!people) setShown(null)
  }, [people])
  useEffect(() => askIn(0), [people, changes, askIn])
  useEffect(() => {
    let turnedAt = -REST
    return useReader.subscribe(({ relocation: page }, { relocation: was }) => {
      if (!page || page === was) return
      // (told of again as the book's pages are counted: that puts nothing off)
      if (page.location === was?.location) {
        if (!waiting.current) askIn(REST)
        return
      }
      // one page back is asked about at once, as nothing is shown until then
      const alone = performance.now() - turnedAt > REST
      turnedAt = performance.now()
      askIn(alone && was && mayBeBefore(page, was) ? 0 : REST)
    })
  }, [askIn])
  useEffect(
    () => () => {
      asked.current++
      waiting.current = null
    },
    []
  )
  return { shown, ahead }
}

interface RowProps {
  name: string
  times: number
  /** both, in words */
  label: string
  lang: string
  /** the length of its bar, in percent */
  share: number
  /** the one Tab goes to, and the arrows go on from */
  here: boolean
  /** their card is open */
  open: boolean
  /** they were looked for from their card */
  sought: boolean
}

/** 寶玉 of 寶玉兒 */
const withoutEr = (name: string): string => name.replace(/(?<=..)[兒儿]$/, '')

const Row = memo(function Row({ name, times, label, lang, share, here, open, sought }: RowProps): React.JSX.Element {
  return (
    <li>
      <button data-name={name} tabIndex={here ? 0 : -1} aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-current={sought || undefined}>
        <span className="people-name" lang={lang}>
          {name}
        </span>
        <span className="people-bar">
          <i style={{ width: `${share}%` }} />
        </span>
        <span className="people-times">{times}</span>
      </button>
    </li>
  )
})

/** Opens somebody's card beside their row, as far as the page in view goes. */
function openCard(name: string, row: Element, place: Place, byKeyboard: boolean): void {
  const rect = row.getBoundingClientRect()
  const pane = row.closest('.notes-sidebar')!.getBoundingClientRect()
  // (as beside a vertical line: the pane is the line, and the card goes to its right, over the page)
  const line = new DOMRect(pane.left, rect.top, pane.width + CARD_GAP, rect.height)
  getEngine()?.clearSelection()
  useReader.setState({
    person: { name, place, anchor: { rect, line, flow: 'vertical-rl' }, byKeyboard, fromList: true },
    selection: null,
    activeAnnotation: null,
    bookNote: null,
    lookup: null,
    panel: null
  })
}

const KEYS: Record<string, (at: number, last: number) => number> = {
  ArrowDown: (at) => at + 1,
  ArrowUp: (at) => at - 1,
  PageDown: (at) => at + 10,
  PageUp: (at) => at - 10,
  Home: () => 0,
  End: (_at, last) => last
}

/** Those met, each with a bar and a count; the arrows go from one to the next, and Enter opens their card. */
const People = memo(function People({ met, until, page, changes }: Shown): React.JSX.Element {
  const t = useT()
  const lang = scriptLang(usePageScript())
  const open = useReader((s) => s.person?.name)
  const list = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState<string>()
  const peopleAt = useReader((s) => s.peopleAt)
  const sought = peopleAt && changes >= peopleAt.changes && met.find(({ name }) => peopleAt.names.map(withoutEr).includes(withoutEr(name)))?.name
  const here = met.some(({ name }) => name === at) ? at : (sought ?? met[0].name)
  const last = met.length - 1

  const rows = (): HTMLElement[] => [...(list.current?.querySelectorAll('button') ?? [])]

  // somebody looked for from their card has their row in the middle of the pane, once it is there.
  // (Not one who is named a second time pages later: they are only marked. So they are for a reader
  // who has gone on to another row meanwhile, and wherever else that is, the keys stay there.)
  const found = useRef<typeof peopleAt>(null)
  useLayoutEffect(() => {
    if (!sought || found.current === peopleAt || performance.now() - peopleAt!.since > LOOKED_FOR) return
    found.current = peopleAt
    const goneOn = peopleAt!.goneOn?.()
    if (goneOn && list.current!.contains(document.activeElement)) return
    const row = rows().find((el) => el.dataset.name === sought)!
    const pane = row.closest('.notes-scroll')!
    const [a, b] = [row.getBoundingClientRect(), pane.getBoundingClientRect()]
    pane.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2)
    setAt(sought)
    if (goneOn === false) row.focus({ preventScroll: true })
  }, [sought, peopleAt])

  // (a row taken out of the list takes the focus with it: the one in its place has it then)
  const focused = list.current?.contains(document.activeElement) ? rows().indexOf(document.activeElement as HTMLElement) : -1
  useLayoutEffect(() => {
    if (focused >= 0 && document.activeElement === document.body) rows()[Math.min(focused, last)].focus({ preventScroll: true })
  })

  // (...and with the last one the keys go on among the words under the list)
  useLayoutEffect(
    () => () => {
      if (list.current?.contains(document.activeElement)) focusFirst(document.querySelector('.people-not button'), document.querySelector('.notes-tabs [aria-selected="true"]'))
    },
    []
  )

  useEffect(() => {
    if (open) useReader.setState({ peopleAt: null })
  }, [open])

  // pressed as the page has just moved, and the list is not of it yet: their card is opened from the
  // one that is, a moment later, if they are in it
  const pressed = useRef<{ name: string; at: number; byKeyboard: boolean } | null>(null)
  useLayoutEffect(() => {
    const was = pressed.current
    pressed.current = null
    const row = was && performance.now() - was.at < SOON && rows().find((el) => el.dataset.name === was.name)
    if (row) openCard(was.name, row, until, was.byKeyboard)
  }, [until, page])
  const press = (e: React.MouseEvent): void => {
    const row = (e.target as Element).closest('button')
    const now = useReader.getState().relocation
    if (!row || !now) return
    const [name, byKeyboard] = [row.dataset.name!, e.detail === 0]
    if (mayBeBefore(now, page)) pressed.current = { name, at: performance.now(), byKeyboard }
    else openCard(name, row, until, byKeyboard)
  }
  const keys = (e: React.KeyboardEvent): void => {
    const go = Object.hasOwn(KEYS, e.key) && !e.ctrlKey && !e.altKey && KEYS[e.key]
    const now = rows().indexOf(e.target as HTMLElement)
    if (!go || now < 0) return
    e.preventDefault()
    rows()[Math.max(0, Math.min(go(now, last), last))].focus()
  }

  return (
    <ul ref={list} aria-label={t('people')} onClick={press} onKeyDown={keys} onFocus={(e) => setAt((e.target as HTMLElement).dataset.name)}>
      {met.map(({ name, times }) => (
        <Row
          key={name}
          name={name}
          times={times}
          label={t('peopleRow', { name, n: times })}
          lang={lang}
          share={Math.max(2, Math.round(100 * Math.sqrt(times / met[0].times)))}
          here={name === here}
          open={name === open}
          sought={name === sought}
        />
      ))}
    </ul>
  )
})

/** The words the reader has said are no names, the one said last first, each with a way back. */
function NotNames(): React.JSX.Element | null {
  const t = useT()
  const lang = scriptLang(usePageScript())
  const words = wordsNotNames(useReader((s) => s.data.notNames))
  if (!words.length) return null
  const putBack = (word: string, button: HTMLElement): void => {
    // (the keys go on from the next one, or from the list)
    if (document.activeElement === button) {
      const row = button.closest('li')!
      const beside = [row.nextElementSibling, row.previousElementSibling].map((li) => li?.querySelector('button'))
      focusFirst(...beside, document.querySelector('.people-list [tabindex="0"]'))
    }
    sayNotName(word, true)
  }
  return (
    <section className="people-not">
      <h3>{t('notNames')}</h3>
      <ul>
        {words.map((word) => (
          <li key={word}>
            <span lang={lang}>{word}</span>
            <button className="btn subtle" aria-label={t('isANameLabel', { name: word })} onClick={(e) => putBack(word, e.currentTarget)}>
              {t('isAName')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** 「人物」 in the notes pane: those met up to the page in view, the most mentioned first, and the words that are no names. */
export function PeopleTab(): React.JSX.Element {
  const t = useT()
  const script = usePageScript()
  const { shown, ahead } = useMet()
  useEffect(
    () => () => {
      useReader.setState({ peopleAt: null })
      if (useReader.getState().person?.fromList) closePerson()
    },
    []
  )
  // (the tab goes as the people aren't told of any more: the notes are in its place)
  const tab = useRef<HTMLDivElement>(null)
  useLayoutEffect(
    () => () => {
      if (tab.current?.contains(document.activeElement)) focusFirst(document.querySelector('.notes-tabs [data-tab="notes"]'))
    },
    []
  )
  // (a Chinese character is an em wide: the bars begin under each other)
  const longest = Math.min(8, Math.max(2, ...(shown?.met ?? []).map(({ name }) => name.length)))
  return (
    <div ref={tab} className="people-tab" style={{ '--book-font': fontCss(BOOK_FONT, script), '--longest': longest } as React.CSSProperties}>
      {!!shown?.met.length && (
        <div className={`people-list${ahead ? ' ahead' : ''}`} aria-busy={ahead}>
          <p className="people-order">{t('peopleOrder')}</p>
          <People {...shown} />
        </div>
      )}
      {shown && !shown.met.length && (
        <div className="panel-empty">
          <IconPerson />
          <strong>{t('nobodyYet')}</strong>
          <span>{t('nobodyYetHint')}</span>
        </div>
      )}
      <NotNames />
    </div>
  )
}
