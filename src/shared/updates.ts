/**
 * New-version checks. Pure functions, shared by the main process (which asks GitHub)
 * and the tests.
 */
import { SOURCE_CODE_URL } from './types'

/** The latest published release: drafts and pre-releases are never returned here. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/ryandev0505/pagewell/releases/latest'

/** Only release pages of this repository are ever opened from an update notice. */
const RELEASE_PAGE_PREFIX = `${SOURCE_CODE_URL}/releases/`

export interface ReleaseInfo {
  /** 1.6.0 (no leading v) */
  version: string
  /** the release page on GitHub */
  url: string
}

/** "1.6.0" or "v1.6.0" as [1, 6, 0]; anything else (1.6, 1.6.0-beta) is null. */
export function parseVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** True when `latest` is a later version than `current`. */
export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

/** The release in GitHub's "latest release" answer, or null when it isn't one we trust. */
export function releaseFromJson(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null
  const r = json as Record<string, unknown>
  if (r.draft === true || r.prerelease === true) return null
  if (typeof r.tag_name !== 'string' || typeof r.html_url !== 'string') return null
  const version = parseVersion(r.tag_name)
  if (!version || !r.html_url.startsWith(RELEASE_PAGE_PREFIX)) return null
  return { version: version.join('.'), url: r.html_url }
}
