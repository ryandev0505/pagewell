import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type ChineseEntry, type ChineseReading, type DictionaryState, type EnglishEntry, type LookupResult, offersDictionary } from '@shared/dictionary'
import { IconChevronLeft } from '../components/Icons'
import { Popover } from '../components/Popover'
import { useAppStore, useT, type Translate } from '../lib/app-store'
import { formatBytes } from '../lib/data-health'
import { DICTIONARY_ERRORS, DICTIONARY_LABELS, useDictionaries } from '../lib/dictionaries'
import type { I18nKey } from '../lib/i18n'
import { type Convert, loadTraditional } from './chinese'
import { chineseGlosses, chineseSenses, englishDefinitions, lineQuoted, type QuotedLine, type SenseGroup, withPictures } from './entry-text'
import { chineseWords, englishWords, type LookupWords } from './lookup'
import { searchWeb } from './reader-actions'
import { closeLookup, type Lookup, pageScript, useReader } from './reader-store'
import { placeSlip, usePutAway } from './slip'
import { BOOK_FONT, fontCss } from './themes'

/** The height a slip may come to: it opens on the side of its line that has room for it. */
const ROOM = 420

/** Where the focus starts in a slip opened from the keyboard, and where it goes when the slip changes. */
const FIRST = '.dict-choices button, .dict-body, .dict-offer-actions button:last-child, .dict-nothing button'

const FORMS: Record<string, I18nKey> = {
  p: 'formPast',
  d: 'formParticiple',
  i: 'formIng',
  '3': 'formThird',
  s: 'formPlural',
  r: 'formMore',
  t: 'formMost'
}

interface Answer {
  result: LookupResult
  /** the line round the word looked up, in the characters of the dictionary */
  before: string
  after: string
  /** turns Simplified characters into Traditional ones, one by one */
  traditional: Convert
  ambiguous: boolean
}

/** Asks for what is selected, or for a word of it the reader picked from those offered. */
async function ask(lookup: Lookup, picked: string | null): Promise<Answer> {
  const { dictionary, text } = lookup
  let { before, after } = lookup
  const traditional = await loadTraditional(false)
  let asked: LookupWords
  if (dictionary === 'en') asked = picked ? { words: [picked], ambiguous: false } : englishWords(text)
  else {
    asked = chineseWords(text, before, after, pageScript(), traditional)
    if (pageScript() === 'hans') [before, after] = [traditional(before), traditional(after)]
    if (picked) {
      // a word of the phrase: the rest of the phrase is part of the line round it
      const at = asked.words[0].indexOf(picked)
      if (at >= 0) [before, after] = [before + asked.words[0].slice(0, at), asked.words[0].slice(at + picked.length) + after]
      asked = { words: [picked], ambiguous: false }
    }
  }
  const result = await window.folio.lookUp({ dictionary, words: asked.words })
  return { result, before, after, traditional, ambiguous: asked.ambiguous }
}

/** Text in which the dictionary draws some characters as pictures, in the ink of the text. */
function Text({ children, pictures }: { children: string; pictures?: Record<string, string> }): React.JSX.Element {
  return (
    <>
      {withPictures(children).map(({ text, picture }, i) =>
        picture ? (
          pictures?.[picture] ? (
            <span key={i} className="dict-picture" role="img" aria-label="〓" style={{ maskImage: `url("${pictures[picture]}")` }} />
          ) : (
            '〓'
          )
        ) : (
          <Fragment key={i}>{text}</Fragment>
        )
      )}
    </>
  )
}

function Senses({ groups, here, pictures, t }: { groups: SenseGroup[]; here: QuotedLine | null; pictures?: Record<string, string>; t: Translate }): React.JSX.Element {
  return (
    <>
      {groups.map(({ label, senses }, g) => (
        <div key={g} className="dict-group">
          {label && <span className="dict-class">{label}</span>}
          <div className="dict-senses">
            {senses.map(({ number, runs }, s) => {
              const isHere = here?.group === g && here.sense === s
              return (
                <div key={s} className={`dict-sense${number ? ' numbered' : ''}${isHere ? ' here' : ''}`}>
                  {number && <span className="dict-number">{number}</span>}
                  {runs.map(({ text, quote }, r) => (
                    <span key={r} className={quote ? `dict-quote${isHere && here.run === r ? ' line' : ''}` : undefined}>
                      <Text pictures={pictures}>{text}</Text>
                    </span>
                  ))}
                  {isHere && <span className="dict-here">{t('dictThisLine')}</span>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}

/** How a reading is said, and another way the dictionary gives for it. */
function Sounds({ reading }: { reading: ChineseReading }): React.JSX.Element | null {
  const { bopomofo, pinyin, other } = reading
  if (!bopomofo && !pinyin) return null
  return (
    <h3 className="dict-sounds">
      <span className="dict-bopomofo">{bopomofo}</span>
      <span className="dict-pinyin">{pinyin}</span>
      {other && (
        <span className="dict-other-sound">
          （{other.kind}）<span className="dict-bopomofo">{other.bopomofo}</span> <span className="dict-pinyin">{other.pinyin}</span>
        </span>
      )}
    </h3>
  )
}

function Chinese({ entry, word, answer, pictures }: { entry: ChineseEntry; word: string; answer: Answer; pictures?: Record<string, string> }): React.JSX.Element {
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const readings = useMemo(() => entry.readings.map((r) => chineseSenses(r.text)), [entry])
  const here = useMemo(() => lineQuoted(readings, word, answer.before, answer.after), [readings, word, answer])
  // The readings stay in the dictionary's order: the one this line uses is marked, and brought
  // into view. (A frame later, once the slip has its size. In braces: Chromium's scrollIntoView
  // returns a promise, which React would call to clean up.)
  useLayoutEffect(() => {
    if (!here) return
    const frame = requestAnimationFrame(() => {
      ref.current?.querySelector('.here')?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [here])
  return (
    <section ref={ref} className="dict-entry" lang="zh-Hant">
      <header className="dict-head">
        <h2>
          <Text pictures={pictures}>{entry.title}</Text>
        </h2>
        {entry.radical && <span className="dict-strokes">{t('dictStrokes', { radical: entry.radical, n: entry.strokes })}</span>}
      </header>
      {entry.readings.map((reading, i) => (
        <div key={i} className="dict-reading">
          <Sounds reading={reading} />
          <Senses groups={readings[i]} here={here?.reading === i ? here : null} pictures={pictures} t={t} />
          {(
            [
              ['dictSimilar', reading.similar],
              ['dictOpposite', reading.opposite]
            ] as const
          ).map(
            ([label, words]) =>
              words && (
                <p key={label} className="dict-related">
                  <span>{t(label)}</span>
                  <Text pictures={pictures}>{words}</Text>
                </p>
              )
          )}
        </div>
      ))}
    </section>
  )
}

function English({ entry, traditional }: { entry: EnglishEntry; traditional: Convert }): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const { formOf } = entry
  const kinds = [...(formOf?.kinds ?? '')].map((kind) => t(FORMS[kind])).join(t('formAnd'))
  // ECDICT's glosses are in Simplified characters. Converted one by one, never by phrase:
  // 支持 would become 支援, which is another word.
  const gloss = language === 'zh-CN' ? entry.translation : traditional(entry.translation)
  const glosses = (
    <div key="zh" className="dict-glosses" lang={language === 'zh-CN' ? 'zh-Hans' : 'zh-Hant'}>
      {chineseGlosses(gloss).map(({ label, text }, i) => (
        <p key={i}>
          {label && <span className={/[a-z]/.test(label) ? 'dict-pos' : 'dict-field'}>{label}</span>}
          {text}
        </p>
      ))}
    </div>
  )
  const definitions = entry.definition && (
    <div key="en" className="dict-definitions" lang="en">
      {englishDefinitions(entry.definition).map(({ label, texts }, i) => (
        <div key={i} className="dict-definition">
          {label && <span className="dict-pos">{label}</span>}
          {texts.length > 1 ? (
            <ol>
              {texts.map((text, j) => (
                <li key={j}>{text}</li>
              ))}
            </ol>
          ) : (
            <p>{texts[0]}</p>
          )}
        </div>
      ))}
    </div>
  )
  return (
    <section className={`dict-entry ${language === 'en' ? 'english-first' : 'chinese-first'}`}>
      {formOf && <p className="dict-form">{t('dictFormOf', { form: formOf.form, word: entry.word, kinds: kinds || t('formAny') })}</p>}
      <header className="dict-head">
        <h2 lang="en">{entry.word}</h2>
        {entry.phonetic && <span className="dict-phonetic">/{entry.phonetic}/</span>}
      </header>
      {language === 'en' ? [definitions, glosses] : [glosses, definitions]}
    </section>
  )
}

/** The words offered: those of a phrase that has no entry, or the others a character may stand for. */
function Choices({ label, words, current, onPick }: { label: string; words: string[]; current: string | null; onPick(word: string): void }): React.JSX.Element {
  return (
    <div className="dict-choices" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {words.map((word) => (
          <button key={word} aria-pressed={word === current} onClick={() => onPick(word)}>
            {word}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The offer to download a dictionary, its progress, and what went wrong. */
function Offer({ state, text }: { state: DictionaryState; text: string }): React.JSX.Element {
  const t = useT()
  const { id, progress, error } = state
  const labels = DICTIONARY_LABELS[id]
  const size = formatBytes(state.packedBytes)
  if (progress !== undefined) {
    const done = progress >= 1
    return (
      <div className="dict-offer" aria-live="polite">
        <h2>{t(done ? 'dictChecking' : 'dictDownloading', { name: t(labels.name) })}</h2>
        <div className="progress" role="progressbar" aria-label={t(labels.get)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="dict-offer-actions">
          <span className="dict-offer-count">{t('dictProgress', { done: formatBytes(progress * state.packedBytes), size })}</span>
          <button className="btn subtle" onClick={() => void window.folio.cancelDictionary(id)}>
            {t('cancel')}
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="dict-offer">
      <h2>{t(labels.get)}</h2>
      {error ? (
        <p className="dict-error" role="alert">
          {t(DICTIONARY_ERRORS[error], { size: formatBytes(state.packedBytes + state.bytes) })}
        </p>
      ) : (
        <p>{t('dictOfferBody')}</p>
      )}
      <dl>
        <dt>{t('dictSource')}</dt>
        <dd>{t(labels.source)}</dd>
        <dt>{t('dictSize')}</dt>
        <dd>{t('dictSizes', { download: size, disk: formatBytes(state.bytes) })}</dd>
        <dt>{t('dictLicense')}</dt>
        <dd>{t(labels.license)}</dd>
        <dt>{t('dictFrom')}</dt>
        <dd>{t('dictFromGitHub')}</dd>
      </dl>
      <div className="dict-offer-actions">
        <button className="btn subtle" onClick={() => (searchWeb(text), closeLookup())}>
          {t('searchWeb')}
        </button>
        <button className="btn accent" onClick={() => void window.folio.downloadDictionary(id)}>
          {t(error ? 'retry' : 'downloadUpdate')}
        </button>
      </div>
    </div>
  )
}

/** A press elsewhere puts away the note the word was looked up in as well. */
function putAway(): void {
  closeLookup()
  useReader.setState({ bookNote: null })
}

function Slip({ lookup }: { lookup: Lookup }): React.JSX.Element | null {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const state = useDictionaries()?.find((d) => d.id === lookup.dictionary)
  const inNote = useReader((s) => !!s.bookNote)
  const [picked, setPicked] = useState<string | null>(null)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [choices, setChoices] = useState<{ words: string[]; none: boolean } | null>(null)
  const installed = state?.installed

  useEffect(() => {
    let live = true
    ask(lookup, picked).then(
      (next) => {
        if (!live) return
        const { result } = next
        if (!picked) {
          const others = result.kind === 'found' && next.ambiguous ? result.others : []
          if (result.kind === 'none' && result.pieces.length) setChoices({ words: result.pieces, none: true })
          else setChoices(others.length && result.kind === 'found' ? { words: [result.word, ...others], none: false } : null)
        }
        setAnswer(next)
      },
      (err: unknown) => {
        console.error('Lookup failed', err)
        if (live) closeLookup()
      }
    )
    return () => {
      live = false
    }
    // (asked again when the dictionary comes, or goes)
  }, [lookup, picked, installed])

  const result = answer?.result

  // By the height it would take, not the one it was last made to fit: an answer that was short
  // and sat in a small room would keep a long one in it.
  const place = useCallback(
    (el: HTMLElement) => {
      const fitted = el.style.maxHeight
      el.style.maxHeight = ''
      const to = placeSlip(el, lookup.anchor, ROOM)
      el.style.maxHeight = fitted
      return to
    },
    [lookup]
  )

  // What had the focus goes when the slip changes (Download, once it is here): the focus stays
  // in the slip, on the entry, so that the keys go on working in it.
  const slip = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const offering = result?.kind === 'missing' && !!state
  const phase = offering ? (state.progress !== undefined ? 'download' : 'offer') : result?.kind
  useLayoutEffect(() => {
    const el = slip.current
    if (el && held.current && !el.contains(document.activeElement)) el.querySelector<HTMLElement>(FIRST)?.focus({ preventScroll: true })
  }, [phase])

  // (nothing is drawn for the few milliseconds a lookup takes: an empty slip would only flash)
  if (!answer || !result || (result.kind === 'missing' && !state)) return null

  const credit = result.kind === 'missing' ? null : result.credit
  return (
    <Popover
      anchorRect={lookup.anchor.rect}
      onClose={putAway}
      onEscape={closeLookup}
      className="dict"
      place={place}
      label={t('lookUp')}
      takeFocus
      initialFocus={FIRST}
    >
      <div
        ref={slip}
        className="dict-slip"
        onFocus={() => (held.current = true)}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) held.current = false
        }}
      >
        {inNote && (
          <button className="dict-back" onClick={closeLookup}>
            <IconChevronLeft />
            {t('backToNote')}
          </button>
        )}
        {offering && <Offer state={state} text={lookup.text} />}
        {choices && !offering && (
          <Choices
            label={choices.none ? t('dictPieces', { q: lookup.text.trim() }) : t('dictMayBe')}
            words={choices.words}
            current={picked ?? (result.kind === 'found' ? result.word : null)}
            onPick={setPicked}
          />
        )}
        {result.kind === 'none' && !choices && (
          <div className="dict-nothing">
            <p>{t('dictNone', { q: lookup.text.trim() })}</p>
            <button className="btn subtle" onClick={() => (searchWeb(lookup.text), closeLookup())}>
              {t('searchWeb')}
            </button>
          </div>
        )}
        {result.kind === 'found' && (
          <div
            // a new word starts at its top
            key={result.word}
            className="dict-body"
            tabIndex={0}
            role="group"
            aria-label={result.word}
            style={{ fontFamily: fontCss(BOOK_FONT, language === 'zh-CN' ? 'hans' : 'hant') }}
          >
            {result.chinese?.map((entry) => <Chinese key={entry.title} entry={entry} word={result.word} answer={answer} pictures={result.pictures} />)}
            {result.english?.map((entry, i) => <English key={i} entry={entry} traditional={answer.traditional} />)}
          </div>
        )}
        {credit && (
          <button className="dict-credit" title={credit.site} onClick={() => void window.folio.openExternal(credit.site)}>
            {credit.text}
          </button>
        )}
      </div>
    </Popover>
  )
}

/**
 * A word looked up, in a slip beside its line, like a note of the book's: its entry, whole; or
 * the words a phrase without one is made of; or, the first time, the offer to download the
 * dictionary it needs.
 */
export function DictionarySlip(): React.JSX.Element | null {
  const lookup = useReader((s) => s.lookup)
  const language = useAppStore((s) => s.settings.language)
  usePutAway(!!lookup, closeLookup)
  // put away too when the interface changes to a language that doesn't offer its dictionary
  const offered = !lookup || offersDictionary(lookup.dictionary, language)
  useEffect(() => {
    if (!offered) closeLookup()
  }, [offered])
  return lookup && offered ? <Slip key={lookup.id} lookup={lookup} /> : null
}
