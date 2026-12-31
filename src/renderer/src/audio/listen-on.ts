// The offer to go where another PC has listened on to in this book (lib/place-keeper.ts), and the
// way back from there.
import { useRef, useState } from 'react'
import type { BookData } from '@shared/types'
import { type ElsewherePlace, type Place, PlaceKeeper } from '../lib/place-keeper'
import { isNear } from './location'

/** Moments this close are one place. */
const NEAR_SECONDS = 30
/** The reader has moved, when they are farther than this from where they went. */
const MOVED_SECONDS = 5
/** Listened on this long from where the other PC was, the reader doesn't want to go back. */
const BACK_SECONDS = 60

export interface Player {
  /** Where the player is; null before anything is loaded. */
  position(): ElsewherePlace | null
  isPlaying(): boolean
  /** A place as this book has it: another PC's may be of another form of it. */
  own(location: string): string
  /** Goes to a place, playing on if it is; gives where that is, if this copy is shorter. */
  goTo(location: string): string
  /** Sends a place to be kept. */
  save(place: Place): void
}

export interface ListenOn {
  /** where another PC has listened on to while the book was open here */
  offer: ElsewherePlace | null
  /** whether the player has gone there, and the reader may want to go back */
  gone: boolean
  opened(data: BookData): void
  came(data: BookData): void
  /** Where the player is, or was last known to be while nothing is loaded. */
  here(): Place
  /** Sends where the player is, unless another PC's place is the later one. */
  save(): void
  /** Sends a place the player is about to be at. */
  sends(place: Place): void
  atClosing(): Place
  /** The player has gone on. */
  shown(): void
  go(): void
  goBack(): void
  close(): void
}

/** A player's place in its book: `player` may be another one each time, the rest stays. */
export function listenOn(player: () => Player, changed: () => void): ListenOn {
  /** the place the main process has from this window: what it is while nothing is loaded, or is where it was left */
  let last: Place = {}
  let offer: ElsewherePlace | null = null
  let back: { from: Place; to: string } | null = null
  const here = (): Place => {
    const now = player().position()
    return now && now.location !== last.location ? now : last
  }
  const keeper = new PlaceKeeper({
    here,
    isHere: (location) => isNear(here().location, location, NEAR_SECONDS),
    // (a player left on at both PCs would offer the other's place again and again)
    isGoingOn: () => player().isPlaying(),
    offered: () => offer,
    offer: (place) => {
      if (offer === place) return
      offer = place
      changed()
    }
  })
  const own = (data: BookData): BookData => (data.location === undefined ? data : { ...data, location: player().own(data.location) })
  const sends = (place: Place): void => {
    last = keeper.sends(place)
    player().save(place)
  }
  const leave = (): void => {
    if (!back) return
    back = null
    changed()
  }
  return {
    get offer() {
      return offer
    },
    get gone() {
      return !!back
    },
    opened(data) {
      const { location, progress } = own(data)
      last = { location, progress }
      keeper.opened({ ...data, location })
    },
    came: (data) => keeper.came(own(data)),
    here,
    save() {
      if (!player().position()) return
      const place = keeper.toSend()
      if (!place) return
      last = place
      player().save(place)
    },
    sends,
    atClosing: () => (player().position() ? keeper.atClosing() : {}),
    shown() {
      keeper.shown()
      if (back && !isNear(here().location, back.to, BACK_SECONDS)) leave()
    },
    go() {
      if (!offer) return
      // (gone on from there at once, as the other PC did: back is still where the reader was)
      const [from, to] = [back && isNear(here().location, back.to, MOVED_SECONDS) ? back.from : here(), offer]
      keeper.withdraw()
      back = { from, to: player().goTo(to.location) }
      sends(to)
      changed()
    },
    goBack() {
      const from = back?.from
      leave()
      if (from?.location === undefined) return
      player().goTo(from.location)
      sends(from)
    },
    close() {
      if (offer) keeper.stay()
      leave()
    }
  }
}

/** The place of the player that is drawn, drawn again when the offer comes or goes. */
export function useListenOn(player: Player): ListenOn {
  const [, draw] = useState(0)
  const now = useRef(player)
  now.current = player
  const [place] = useState(() => listenOn(() => now.current, () => draw((n) => n + 1)))
  return place
}
