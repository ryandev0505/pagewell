import { IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import type { ListenOn } from './listen-on'
import { formatTime, parseAudioLocation } from './location'

/**
 * "You’re at 12:34 on another PC. Go there": at the foot of a player left open while the book was
 * listened to elsewhere. Nothing is played there until the reader says so; then there is a way back.
 */
export function ListenOnNotice({ place, chapters }: { place: ListenOn; chapters: boolean }): React.JSX.Element | null {
  const t = useT()
  const { offer, gone } = place
  if (!offer && !gone) return null
  const { track, time } = parseAudioLocation(offer?.location)
  const elsewhere = chapters ? t('listenedElsewhereChapter', { n: track + 1, t: formatTime(time) }) : t('listenedElsewhere', { t: formatTime(time) })
  return (
    <div className="audio-listen-on" role="status" data-testid="listen-on">
      <span>{offer ? elsewhere : t('listenedThere')}</span>
      <button className="btn" onClick={offer ? place.go : place.goBack}>
        {t(offer ? 'goThere' : 'goBack')}
      </button>
      <button className="btn subtle icon" aria-label={t('close')} title={t('close')} onClick={place.close}>
        <IconX />
      </button>
    </div>
  )
}
