import { app, net } from 'electron'
import type { UpdateStatus } from '../shared/types'
import { isNewerVersion, releaseFromJson } from '../shared/updates'

const DAY = 24 * 60 * 60 * 1000

interface UpdateCheckerOptions {
  /** false in the Microsoft Store version: no checks at all */
  supported: boolean
  /** where to ask for the latest release; null makes every check fail without going online */
  feedUrl: string | null
  onChange(status: UpdateStatus): void
}

/**
 * Asks GitHub for the latest release and compares it with this version. Nothing is
 * downloaded: a newer version is only reported, and the reader gets it from its page.
 */
export class UpdateChecker {
  private status: UpdateStatus
  private firstCheck: ReturnType<typeof setTimeout> | null = null
  private daily: ReturnType<typeof setInterval> | null = null
  private running: Promise<UpdateStatus> | null = null

  constructor(private readonly options: UpdateCheckerOptions) {
    this.status = { supported: options.supported, state: 'idle' }
  }

  get current(): UpdateStatus {
    return this.status
  }

  /** Check after `delayMs` and then once a day, or stop checking. */
  setAutomatic(on: boolean, delayMs: number): void {
    if (this.firstCheck) clearTimeout(this.firstCheck)
    if (this.daily) clearInterval(this.daily)
    this.firstCheck = this.daily = null
    if (!on || !this.options.supported || !this.options.feedUrl) return
    this.firstCheck = setTimeout(() => void this.check(), delayMs)
    this.daily = setInterval(() => void this.check(), DAY)
  }

  check(): Promise<UpdateStatus> {
    if (!this.options.supported) return Promise.resolve(this.status)
    this.running ??= this.ask().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async ask(): Promise<UpdateStatus> {
    this.set({ ...this.status, state: 'checking' })
    const latest = await this.fetchLatest()
    if (!latest) {
      // a failed daily check keeps a new version that an earlier one found
      this.set(this.status.latest ? { ...this.status, state: 'available' } : { supported: true, state: 'failed' })
    } else if (isNewerVersion(latest.version, app.getVersion())) {
      this.set({ supported: true, state: 'available', latest })
    } else {
      this.set({ supported: true, state: 'current' })
    }
    return this.status
  }

  private async fetchLatest(): Promise<{ version: string; url: string } | null> {
    if (!this.options.feedUrl) return null
    try {
      const res = await net.fetch(this.options.feedUrl, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(15_000)
      })
      if (!res.ok) return null
      return releaseFromJson(await res.json())
    } catch {
      return null
    }
  }

  private set(status: UpdateStatus): void {
    this.status = status
    this.options.onChange(status)
  }
}
