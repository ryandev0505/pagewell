import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../src/shared/language'
import { translate, type I18nKey } from '../src/renderer/src/lib/i18n'

// A count of one has its own words, chosen where the count is shown (n === 1 ? …One : …):
// English says "1 result", not "1 results"; Chinese says it the same either way.
const COUNTS: [one: I18nKey, many: I18nKey][] = [
  ['resultsCountOne', 'resultsCount'],
  ['searchUnreadOne', 'searchUnread'],
  ['pagesLeftInChapterOne', 'pagesLeftInChapter'],
  ['currentStreakOne', 'currentStreak'],
  ['longestStreakOne', 'longestStreak'],
  ['keepReadingToGoalOne', 'keepReadingToGoal'],
  ['minutesOfGoalOne', 'minutesOfGoal'],
  ['booksOfGoalOne', 'booksOfGoal'],
  ['minutesNOne', 'minutesN'],
  ['chaptersNOne', 'chaptersN'],
  ['downloadsNOne', 'downloadsN'],
  ['nBooksOne', 'nBooksMany'],
  ['importAddedOne', 'importAddedMany'],
  ['copiedNotesOne', 'copiedNotesMany'],
  ['personTimesOne', 'personTimes']
]
// one of whatever is counted (minutesOfGoal and booksOfGoal count the goal, g)
const ONE = { n: 1, m: 5, g: 1 }

describe('counts of one', () => {
  it('are singular in English', () => {
    for (const [one] of COUNTS) {
      const text = translate('en', one, ONE)
      expect(text, one).toMatch(/\b1 [a-z]/)
      expect(text, one).not.toMatch(/\b1 [a-z]+s\b/)
    }
  })

  it('read as the count would in Chinese', () => {
    for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
      for (const [one, many] of COUNTS) expect(translate(lang, one, ONE), `${lang} ${one}`).toBe(translate(lang, many, ONE))
    }
  })

  it('leave the other counts plural', () => {
    expect(translate('en', 'resultsCount', { n: 2 })).toBe('2 results')
    expect(translate('en', 'longestStreak', { n: 12 })).toBe('Longest streak: 12 days')
  })
})
