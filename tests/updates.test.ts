import { describe, expect, it } from 'vitest'
import { mergeSettings } from '../src/main/library-store'
import { isNewerVersion, parseVersion, releaseFromJson } from '../src/shared/updates'

const release = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  tag_name: 'v1.6.0',
  html_url: 'https://github.com/ryandev0505/pagewell/releases/tag/v1.6.0',
  draft: false,
  prerelease: false,
  ...over
})

describe('new-version check', () => {
  it('reads release versions', () => {
    expect(parseVersion('v1.6.0')).toEqual([1, 6, 0])
    expect(parseVersion('1.10.2')).toEqual([1, 10, 2])
    expect(parseVersion('1.6')).toBeNull()
    expect(parseVersion('v1.6.0-beta.1')).toBeNull()
    expect(parseVersion('latest')).toBeNull()
  })

  it('compares versions as numbers', () => {
    expect(isNewerVersion('1.6.0', '1.5.0')).toBe(true)
    expect(isNewerVersion('v1.10.0', '1.9.9')).toBe(true)
    expect(isNewerVersion('2.0.0', '1.99.99')).toBe(true)
    expect(isNewerVersion('1.5.1', '1.5.0')).toBe(true)
    expect(isNewerVersion('1.5.0', '1.5.0')).toBe(false)
    expect(isNewerVersion('1.4.9', '1.5.0')).toBe(false)
    expect(isNewerVersion('nonsense', '1.5.0')).toBe(false)
  })

  it("takes the release from GitHub's answer", () => {
    expect(releaseFromJson(release())).toEqual({
      version: '1.6.0',
      url: 'https://github.com/ryandev0505/pagewell/releases/tag/v1.6.0'
    })
  })

  it('ignores drafts, pre-releases, odd tags and pages elsewhere', () => {
    expect(releaseFromJson(release({ draft: true }))).toBeNull()
    expect(releaseFromJson(release({ prerelease: true }))).toBeNull()
    expect(releaseFromJson(release({ tag_name: 'nightly' }))).toBeNull()
    expect(releaseFromJson(release({ html_url: 'https://example.com/pagewell.exe' }))).toBeNull()
    expect(releaseFromJson(release({ html_url: 'https://github.com/someone/pagewell/releases/tag/v1.6.0' }))).toBeNull()
    expect(releaseFromJson({ message: 'API rate limit exceeded' })).toBeNull()
    expect(releaseFromJson(null)).toBeNull()
  })

  it('is on unless turned off', () => {
    expect(mergeSettings(undefined).checkForUpdates).toBe(true)
    expect(mergeSettings({ checkForUpdates: false }).checkForUpdates).toBe(false)
    expect(mergeSettings({ checkForUpdates: 'no' as never }).checkForUpdates).toBe(true)
    expect(mergeSettings({ dismissedUpdate: 3 as never }).dismissedUpdate).toBeUndefined()
    expect(mergeSettings({ dismissedUpdate: '1.6.0' }).dismissedUpdate).toBe('1.6.0')
  })
})
