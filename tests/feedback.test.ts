import { describe, expect, it } from 'vitest'
import { feedbackUrl, windowsLabel } from '../src/shared/feedback'

describe('feedback links', () => {
  it('names the Windows release', () => {
    expect(windowsLabel('10.0.26100')).toBe('Windows 11 (26100)')
    expect(windowsLabel('10.0.22000')).toBe('Windows 11 (22000)')
    expect(windowsLabel('10.0.19045')).toBe('Windows 10 (19045)')
    expect(windowsLabel('')).toBe('Windows')
  })

  it("fills in the bug report's version fields", () => {
    const url = new URL(feedbackUrl('bug', '1.6.0', '10.0.26100'))
    expect(url.origin + url.pathname).toBe('https://github.com/ryandev0505/pagewell/issues/new')
    expect(url.searchParams.get('template')).toBe('bug_report.yml')
    expect(url.searchParams.get('pagewell-version')).toBe('1.6.0')
    expect(url.searchParams.get('windows-version')).toBe('Windows 11 (26100)')
  })

  it('opens the feature request form for an idea', () => {
    const url = new URL(feedbackUrl('idea', '1.6.0', '10.0.26100'))
    expect(url.searchParams.get('template')).toBe('feature_request.yml')
    expect([...url.searchParams.keys()]).toEqual(['template'])
  })
})
