import { useState } from 'react'
import type { ReadBook } from '@shared/types'
import { BookCover } from '../components/BookCover'
import { promptDialog } from '../components/Dialogs'
import { updateSettings, useAppStore, useT } from '../lib/app-store'
import { booksFinishedInYear, minutesRead, streaks } from '../lib/goals'
import { useLibrary } from './library-store'
import { ReviewDialog } from './ReviewDialog'

function Ring({ value }: { value: number }): React.JSX.Element {
  const r = 34
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(1, value))
  return (
    <svg className="goal-ring" viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r={r} className="ring-track" />
      <circle
        cx="40"
        cy="40"
        r={r}
        className="ring-value"
        strokeDasharray={`${c * v} ${c}`}
        transform="rotate(-90 40 40)"
      />
    </svg>
  )
}

/** Home > Reading Goals: Today's Reading and Books Read This Year. */
export function ReadingGoals({ books }: { books: ReadBook[] }): React.JSX.Element | null {
  const t = useT()
  const goals = useAppStore((s) => s.settings.goals)
  const stats = useLibrary((s) => s.stats)
  const removed = useLibrary((s) => s.removedRead)
  const [reviewOpen, setReviewOpen] = useState(false)
  if (!goals.enabled) return null
  const now = new Date()
  const minutes = minutesRead(stats, now)
  const { current, longest } = streaks(stats, goals.dailyMinutes, now)
  const finished = booksFinishedInYear([...books, ...removed], now.getFullYear())
  const met = minutes >= goals.dailyMinutes

  const adjust = async (key: 'dailyMinutes' | 'yearlyBooks'): Promise<void> => {
    const value = await promptDialog({
      title: t('adjustGoal'),
      body: key === 'dailyMinutes' ? t('dailyGoalPrompt') : t('yearlyGoalPrompt'),
      defaultValue: String(goals[key]),
      inputType: 'number'
    })
    const n = Math.round(Number(value))
    if (n >= 1 && n <= 1440) await updateSettings({ goals: { ...goals, [key]: n } })
  }

  const slots = Math.min(12, Math.max(goals.yearlyBooks, finished.length))
  return (
    <section className="section goals-shelf">
      <div className="section-header">
        <h2>{t('readingGoals')}</h2>
        <button className="btn hyperlink see-all" data-testid="open-review" onClick={() => setReviewOpen(true)}>
          {t('readingReview')}
        </button>
      </div>
      {reviewOpen && <ReviewDialog onClose={() => setReviewOpen(false)} />}
      <div className="goals-row">
        <div className="goal-card" data-testid="goal-today">
          <div className="goal-card-head">
            <span className="goal-title">{t('todaysReading')}</span>
            <button className="btn hyperlink see-all" onClick={() => void adjust('dailyMinutes')}>
              {t('adjustGoal')}
            </button>
          </div>
          <div className="goal-today">
            <div className="goal-ring-box">
              <Ring value={minutes / Math.max(1, goals.dailyMinutes)} />
              <span className="goal-ring-text">{minutes}</span>
            </div>
            <div className="goal-today-text">
              <div className="goal-main">{goals.dailyMinutes === 1 ? t('minutesOfGoalOne', { m: minutes }) : t('minutesOfGoal', { m: minutes, g: goals.dailyMinutes })}</div>
              <div className="goal-sub">
                {met ? t('goalMet') : goals.dailyMinutes - minutes === 1 ? t('keepReadingToGoalOne') : t('keepReadingToGoal', { n: goals.dailyMinutes - minutes })}
              </div>
              <div className="goal-sub">
                {current === 1 ? t('currentStreakOne') : t('currentStreak', { n: current })}
                {t('listSeparator')}
                {longest === 1 ? t('longestStreakOne') : t('longestStreak', { n: longest })}
              </div>
            </div>
          </div>
        </div>
        <div className="goal-card" data-testid="goal-year">
          <div className="goal-card-head">
            <span className="goal-title">{t('booksReadThisYear')}</span>
            <button className="btn hyperlink see-all" onClick={() => void adjust('yearlyBooks')}>
              {t('adjustGoal')}
            </button>
          </div>
          <div className="goal-books">
            {Array.from({ length: slots }, (_, i) =>
              finished[i] ? (
                <div key={finished[i].id} className="goal-book">
                  <BookCover book={finished[i]} />
                </div>
              ) : (
                <div key={`slot-${i}`} className="goal-book empty" />
              )
            )}
          </div>
          <div className="goal-main">{goals.yearlyBooks === 1 ? t('booksOfGoalOne', { n: finished.length }) : t('booksOfGoal', { n: finished.length, g: goals.yearlyBooks })}</div>
        </div>
      </div>
    </section>
  )
}
