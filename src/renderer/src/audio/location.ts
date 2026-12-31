/** Saved position: "seconds" for a single file, "track:seconds" for chaptered audiobooks. */
export function parseAudioLocation(location: string | undefined): { track: number; time: number } {
  // (from a file that anyone may have written)
  const whole = (text: string | undefined): number => {
    const n = Math.floor(Number(text))
    return Number.isSafeInteger(n) && n > 0 ? n : 0
  }
  const [a, b] = String(location ?? '').split(':')
  return b === undefined ? { track: 0, time: whole(a) } : { track: whole(a), time: whole(b) }
}

/** A position as a book of so many tracks has it (0: a single file). */
export function locationIn(tracks: number, location: string): string {
  const { track, time } = parseAudioLocation(location)
  return tracks ? `${Math.min(track, tracks - 1)}:${time}` : String(time)
}

/** Whether two positions are within so many seconds of each other, in one track. */
export function isNear(a: string | undefined, b: string | undefined, seconds: number): boolean {
  const [one, other] = [parseAudioLocation(a), parseAudioLocation(b)]
  return one.track === other.track && Math.abs(one.time - other.time) <= seconds
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
