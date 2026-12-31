/** Saved position: "seconds" for a single file, "track:seconds" for chaptered audiobooks. */
export function parseAudioLocation(location: string | undefined): { track: number; time: number } {
  if (!location) return { track: 0, time: 0 }
  const [a, b] = location.split(':')
  return b === undefined ? { track: 0, time: Number(a) || 0 } : { track: Number(a) || 0, time: Number(b) || 0 }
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
