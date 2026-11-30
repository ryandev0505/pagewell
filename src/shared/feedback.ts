/** Links to the project's GitHub issues, for a problem report or an idea. */
import { SOURCE_CODE_URL } from './types'

export type FeedbackKind = 'bug' | 'idea'

/** "10.0.26100" (os.release()) as "Windows 11 (26100)". */
export function windowsLabel(release: string): string {
  const build = Number(release.split('.')[2])
  if (!Number.isFinite(build) || build <= 0) return 'Windows'
  return `${build >= 22000 ? 'Windows 11' : 'Windows 10'} (${build})`
}

/**
 * A new issue on GitHub. A problem report fills in the Pagewell and Windows versions
 * (the form's fields `pagewell-version` and `windows-version`); the reader sees them
 * before sending anything.
 */
export function feedbackUrl(kind: FeedbackKind, appVersion: string, osRelease: string): string {
  const params = new URLSearchParams(
    kind === 'bug'
      ? { template: 'bug_report.yml', 'pagewell-version': appVersion, 'windows-version': windowsLabel(osRelease) }
      : { template: 'feature_request.yml' }
  )
  return `${SOURCE_CODE_URL}/issues/new?${params.toString()}`
}
